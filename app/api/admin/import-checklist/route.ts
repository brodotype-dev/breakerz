import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { checkRole } from '@/lib/auth';
import {
  computePlayerAggregates,
  isMultiPlayerName,
  normalizePlayerName,
  isNonPlayerName,
  type PlayerAggregate,
  type SectionInput,
} from '@/lib/checklist-aggregates';
import { resolvePrintRun } from '@/lib/card-knowledge/print-run';
import { requiredEmbed } from '@/lib/types';

// Larger jumbo checklists (Panini Prizm Football: 32k+ cards across all
// sections + parallels) exceed Vercel's 4.5 MB Function ingress in a single
// POST. The client chunks those imports and sends each chunk with the same
// `playersOverride` (computed locally over the full dataset) so the player +
// player_product aggregates stay invariant across batches. Variants insert
// is dedupe-aware — we SELECT existing (variant_name, card_number) tuples
// for this batch's player_products and skip rows that already exist, so
// re-imports and chunked imports are idempotent.

type SectionConfig = SectionInput;

type ImportRequest = {
  productId: string;
  sections: SectionConfig[];
  // Pre-computed player aggregates from the client. When present, the server
  // uses these directly instead of recomputing from the sections — required
  // for chunked imports where each chunk only sees a slice of the cards.
  playersOverride?: PlayerAggregate[];
};

export async function POST(req: NextRequest) {
  // Accept admin cookie auth OR Authorization: Bearer <CRON_SECRET> for
  // server-to-server bulk-import scripts.
  const authHeader = req.headers.get('authorization');
  const isCron = authHeader === `Bearer ${process.env.CRON_SECRET}`;
  if (!isCron) {
    const auth = await checkRole('admin', 'contributor');
    if (!auth) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body: ImportRequest = await req.json();
  const { productId, sections, playersOverride } = body;

  if (!productId || !sections?.length) {
    return NextResponse.json({ error: 'productId and sections required' }, { status: 400 });
  }

  // Get product sport_id
  const { data: product } = await supabaseAdmin
    .from('products')
    .select('sport_id')
    .eq('id', productId)
    .single();

  if (!product) return NextResponse.json({ error: 'Product not found' }, { status: 404 });

  // --- Step 1: Player aggregates ---
  // Use the client-provided override when present (chunked import path); otherwise
  // compute from this request's sections (single-shot import path). The aggregation
  // logic itself lives in lib/checklist-aggregates.ts so both paths share it.
  const uniquePlayers: PlayerAggregate[] = playersOverride ?? computePlayerAggregates(sections);

  // --- Step 1b: Resolve incoming names onto EXISTING players ---
  //
  // The upsert below conflicts on (name, sport_id), i.e. EXACT string match.
  // That is the limitation the `no_colliding_player_names` invariant already
  // names: "UNIQUE(name,sport_id) misses accents, case, punctuation and
  // NFC/NFD twins". So an import that spells a player differently from the row
  // we already hold creates a second identity rather than updating the first.
  //
  // That is not hypothetical. setchecklists.com's own 2025 Topps Chrome
  // Football file contains BOTH spellings of five players:
  //
  //   C.J. Stroud / CJ Stroud          Cooper DeJean / Cooper Dejean
  //   DeAndre Hopkins / Deandre Hopkins    TreVeyon Henderson / Treveyon Henderson
  //   Dont'e Thornton Jr. / Dont’e Thornton Jr.   (curly apostrophe)
  //
  // Importing it unresolved would have added five forked identities to the 100
  // collision pairs already on the books — and unlike a wrong price, a forked
  // player row never self-heals: it splits EV across two slots, survives every
  // refresh, and shows up in the Discord parser's roster.
  //
  // So: fold each incoming name to the same normalized key the invariant uses,
  // and if an existing player for this sport already matches, adopt THAT row's
  // canonical spelling. First writer wins, which keeps our existing data as
  // the authority rather than letting a third party's file rename our players.
  const nameKey = (n: string) =>
    n
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z ]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  // Canonical spelling = the one ALREADY IN USE, measured by how many
  // player_products point at it — not the first one alphabetically.
  //
  // That distinction matters because we already hold both spellings for three
  // of these, from an earlier import: C.J. Stroud and CJ Stroud, Cooper Dejean
  // and Cooper DeJean, Treveyon and TreVeyon Henderson. Ordering by name would
  // pick "C.J. Stroud" (the period sorts before J) while every product roster
  // actually uses "CJ Stroud", so the import would quietly repoint slots at
  // the unused twin. Usage is the only signal that says which row is real.
  const canonicalByKey = new Map<string, { name: string; uses: number }>();
  {
    const { data, error } = await supabaseAdmin
      .from('players')
      .select('name, player_products(count)')
      .eq('sport_id', requiredEmbed(product.sport_id));
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    for (const r of data ?? []) {
      const name = r.name;
      const k = nameKey(name);
      if (!k) continue;
      // PostgREST returns an aggregate embed as [{ count: n }].
      const uses = Number(r.player_products?.[0]?.count ?? 0);
      const held = canonicalByKey.get(k);
      // Most-used wins; ties fall to the lexicographically smaller name purely
      // so the choice is deterministic across runs.
      if (!held || uses > held.uses || (uses === held.uses && name < held.name)) {
        canonicalByKey.set(k, { name, uses });
      }
    }
  }

  // Also fold duplicates WITHIN this import, so a file carrying both spellings
  // of a player new to us still lands as one row.
  let namesFolded = 0;
  for (const p of uniquePlayers) {
    const k = nameKey(p.name);
    if (!k) continue;
    const canonical = canonicalByKey.get(k);
    if (canonical && canonical.name !== p.name) {
      p.name = canonical.name;
      namesFolded++;
    } else if (!canonical) {
      canonicalByKey.set(k, { name: p.name, uses: 0 });
    }
  }

  // Folding can collide two aggregates onto one name, and the upsert below
  // would then fail outright — Postgres refuses an ON CONFLICT statement that
  // touches the same row twice ("cannot affect row a second time"). Merge
  // instead of letting one silently win: sets ADD (the player really does
  // appear in both sections), rookie and base-appearance OR, card numbers
  // union, and the first team seen is kept since that is the one our existing
  // row already carries.
  const mergedPlayers: PlayerAggregate[] = [];
  {
    const byName = new Map<string, PlayerAggregate>();
    for (const p of uniquePlayers) {
      const existing = byName.get(p.name);
      if (!existing) {
        byName.set(p.name, { ...p, cardNumbers: [...p.cardNumbers] });
        continue;
      }
      existing.hobbySets += p.hobbySets;
      existing.bdSets += p.bdSets;
      existing.isRookie = existing.isRookie || p.isRookie;
      existing.hasBaseAppearance = existing.hasBaseAppearance || p.hasBaseAppearance;
      existing.cardNumbers = Array.from(new Set([...existing.cardNumbers, ...p.cardNumbers]));
    }
    mergedPlayers.push(...byName.values());
  }

  // --- Step 2: Bulk upsert players ---
  const playerRows = mergedPlayers.map(p => ({
    name: p.name,
    team: p.team,
    sport_id: product.sport_id,
    is_rookie: p.isRookie,
  }));

  const { data: upsertedPlayers, error: playerErr } = await supabaseAdmin
    .from('players')
    .upsert(playerRows, { onConflict: 'name,sport_id' })
    .select('id, name');

  if (playerErr) return NextResponse.json({ error: playerErr.message }, { status: 500 });

  const playerNameToId = new Map<string, string>(
    (upsertedPlayers ?? []).map(p => [p.name, p.id])
  );
  const playersCreated = upsertedPlayers?.length ?? 0;

  // --- Step 3: Bulk upsert player_products ---
  // insert_only=true for players who appear ONLY in non-base sections (autograph
  // subsets, themed inserts featuring retired legends, etc.) OR whose name is
  // a multi-player concatenation ("Skubal / Blanco / Valdez" — League Leaders,
  // dual autos, etc.). Both classes are subsets, not slot-eligible base players.
  // Drives slot eligibility: the pricing engine and dashboard counts filter on
  // this flag. checklist_card_numbers is the union of all this player's
  // card_numbers from the parsed checklist — hydrate uses it to scope CH
  // variant attachment.
  const ppRows = mergedPlayers.map(p => {
    const playerId = playerNameToId.get(p.name);
    if (!playerId) return null;
    return {
      player_id: playerId,
      product_id: productId,
      hobby_sets: p.hobbySets,
      bd_only_sets: p.bdSets,
      insert_only: !p.hasBaseAppearance || isMultiPlayerName(p.name),
      checklist_card_numbers: p.cardNumbers.length > 0 ? p.cardNumbers : null,
    };
  }).filter(Boolean) as object[];

  const { data: upsertedPPs, error: ppErr } = await supabaseAdmin
    .from('player_products')
    .upsert(ppRows, { onConflict: 'player_id,product_id' })
    .select('id, player_id');

  if (ppErr) return NextResponse.json({ error: ppErr.message }, { status: 500 });

  // player_id is schema-nullable but is the upsert conflict target, so every
  // returned row has one. Filtered rather than asserted so a null row would be
  // skipped instead of keying the map on null.
  const playerIdToPPId = new Map<string, string>(
    (upsertedPPs ?? [])
      .filter((pp): pp is { id: string; player_id: string } => pp.player_id != null)
      .map(pp => [pp.player_id, pp.id])
  );
  const playerProductsCreated = upsertedPPs?.length ?? 0;

  // --- Step 4: Build variant rows ---
  // If the parser attached a `parallels` list to a card, expand it: one variant
  // row per parallel label (e.g. "Refractor", "Gold /50", "SuperFractor /1"),
  // plus a synthetic "Base" row — Topps checklists don't list Base explicitly
  // but every numbered card has one.
  //
  // If no parallels are attached (older parsers / non-XLSX formats), fall back
  // to the legacy behavior of one variant named after the section.
  type VariantRow = {
    player_product_id: string;
    variant_name: string;
    cardhedger_card_id: null;
    hobby_sets: number;
    bd_only_sets: number;
    card_number: string | null;
    is_sp: boolean;
    print_run: number | null;
  };
  const variantRows: VariantRow[] = [];
  for (const section of sections) {
    for (const card of section.cards) {
      // Match the normalization computePlayerAggregates applied, so variants
      // attach to the normalized player and skipped non-player rows (headers,
      // codes, numbers) produce no variants either.
      const name = normalizePlayerName(card.playerName);
      if (isNonPlayerName(name)) continue;
      const playerId = playerNameToId.get(name);
      if (!playerId) continue;
      const ppId = playerIdToPPId.get(playerId);
      if (!ppId) continue;

      const parallels = card.parallels ?? [];
      const variantNames =
        parallels.length > 0
          ? Array.from(new Set(['Base', ...parallels]))
          : [section.sectionName];

      for (const variantName of variantNames) {
        variantRows.push({
          player_product_id: ppId,
          variant_name: variantName,
          cardhedger_card_id: null,
          hobby_sets: section.hobbySets,
          bd_only_sets: section.bdSets,
          card_number: card.cardNumber ?? null,
          is_sp: card.isSP,
          print_run: resolvePrintRun(variantName, card.printRun),
        });
      }
    }
  }

  // --- Step 5: Dedupe-aware insert ---
  // The DB now enforces uniqueness on
  //   (player_product_id, variant_name, card_number, cardhedger_card_id, print_run)
  // through a UNIQUE NULLS NOT DISTINCT index, so this pre-filter is an
  // optimization and no longer the only guarantee.
  //
  // Two bugs used to live in this block and together they produced the 31,740
  // duplicate variant rows removed on 2026-11-30:
  //
  //   1. The existing-key read had NO pagination, so PostgREST's 1000-row cap
  //      silently truncated it. 200 player_products of a hydrated product hold
  //      far more than 1000 variants, so every variant past row 1000 looked
  //      new and was re-inserted on each import. One O-Pee-Chee card ended up
  //      with seven identical Base rows this way.
  //   2. The key omitted print_run, which both hid real duplicates and skipped
  //      the legitimate /50 and /199 parallels that share a name and number
  //      with the base card.
  // DO NOT ADD cardhedger_card_id TO THIS KEY. It is deliberately absent, and
  // adding it to "match the unique index" is a regression that was shipped and
  // caught in review on 2026-12-01:
  //
  //   the importer always writes cardhedger_card_id = null, so once a CH match
  //   pass annotates a row, a key containing that column no longer recognizes
  //   it. Re-importing the same checklist then inserts an unmatched twin of
  //   every matched variant, and the UNIQUE NULLS NOT DISTINCT index permits it
  //   because NULL is not the card id. Measured blast radius at the time:
  //   36,970 of 36,970 rows on 2025 Topps Chrome Football, >105,000 across the
  //   six largest active products -- more than triple the 31,740 the dedupe
  //   had just removed.
  //
  // The importer's notion of identity is the PHYSICAL CARD: player_product,
  // variant name, card number, print run. cardhedger_card_id is a later
  // annotation applied by matching, not part of a card's identity at import
  // time. The index is intentionally stricter than this key; the upsert below
  // is conflict-tolerant so the difference degrades to a skipped row, never a
  // 500.
  const keyOf = (v: {
    player_product_id: string;
    variant_name: string;
    card_number: string | null;
    print_run: number | null;
  }) =>
    [
      v.player_product_id,
      v.variant_name,
      v.card_number ?? '',
      v.print_run ?? -1,
    ].join('|');

  const ppIdsTouched = Array.from(new Set(variantRows.map(v => v.player_product_id)));
  const existingKeys = new Set<string>();
  if (ppIdsTouched.length > 0) {
    const PP_CHUNK = 200;
    const PAGE = 1000;
    for (let i = 0; i < ppIdsTouched.length; i += PP_CHUNK) {
      const slice = ppIdsTouched.slice(i, i + PP_CHUNK);
      for (let offset = 0; ; offset += PAGE) {
        const { data: existing, error: readErr } = await supabaseAdmin
          .from('player_product_variants')
          .select('player_product_id, variant_name, card_number, print_run')
          .in('player_product_id', slice)
          // Gotcha #14: .range() pagination without a stable sort repeats rows on one
          // page and silently drops others. Do not remove this .order().
          .order('id')
          .range(offset, offset + PAGE - 1);
        if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 });
        if (!existing || existing.length === 0) break;
        for (const r of existing) {
          existingKeys.add(keyOf(r));
        }
        if (existing.length < PAGE) break;
      }
    }
  }

  // Filter against the DB *and* against rows already accepted from this batch:
  // a checklist that lists the same card twice would otherwise insert it twice
  // in a single run, before any DB constraint got a say.
  const seenInBatch = new Set<string>();
  const newVariantRows = variantRows.filter(v => {
    const k = keyOf(v);
    if (existingKeys.has(k) || seenInBatch.has(k)) return false;
    seenInBatch.add(k);
    return true;
  });

  // Insert in chunks of 500 to stay within Supabase limits
  const CHUNK_SIZE = 500;
  let variantsCreated = 0;
  for (let i = 0; i < newVariantRows.length; i += CHUNK_SIZE) {
    const chunk = newVariantRows.slice(i, i + CHUNK_SIZE);
    // Conflict-tolerant: the unique index is the real guarantee, and a
    // concurrent import or a residual duplicate must not 500 the admin flow.
    const { error: variantErr, count } = await supabaseAdmin
      .from('player_product_variants')
      .upsert(chunk, {
        onConflict: 'player_product_id,variant_name,card_number,cardhedger_card_id,print_run',
        ignoreDuplicates: true,
        count: 'exact',
      });
    if (variantErr) return NextResponse.json({ error: variantErr.message }, { status: 500 });
    variantsCreated += count ?? chunk.length;
  }

  return NextResponse.json({
    playersCreated,
    playerProductsCreated,
    variantsCreated,
    variantsSkippedAsDuplicates: variantRows.length - newVariantRows.length,
  });
}
