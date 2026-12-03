// Hydrate player_product_variants directly from ch_set_cache.
//
// Inverts the legacy pipeline (parse checklist → create variants → match to CH)
// by using the pre-loaded CH catalog as the source of truth for what variants
// exist. Variants are born with cardhedger_card_id set, so the matching
// pipeline has nothing to do for them.
//
// See /Users/brody/.claude/plans/polymorphic-gathering-valley.md for context.

import { supabaseAdmin } from './supabase';
import { loadCatalogIndex } from './cardhedger-catalog';
import { resolvePrintRun } from './card-knowledge/print-run';
import type { Database } from '@/lib/database.types';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface HydrateResult {
  insertedCount: number;
  deletedCount: number;
  /** CH players that still didn't resolve to a player_product after auto-create
   *  (should be empty in the normal case; non-zero means an auto-create failed). */
  skippedPlayers: { playerName: string; catalogRows: number }[];
  /** Phase 3: players auto-created in `players` because CH had them and we didn't. */
  autoCreatedPlayers: number;
  /** Phase 3: player_products auto-linked to this product for CH players. */
  autoCreatedPlayerProducts: number;
  /** Phase 4: CH cards skipped because their card_number wasn't in the
   *  player_product's checklist_card_numbers (e.g. S2 card not in S1 product). */
  scopedOutByCardNumber: number;
  /** Size of the derived productScope (union of checklist_card_numbers across
   *  scoped pps). 0 means no checklist has been imported yet; the fallback
   *  predicate is permissive in that case. Non-zero means the fallback is
   *  active and blocks sibling-set leakage for unscoped pps. */
  productScopeSize: number;
  /** Phase 3 discovery rows skipped because their card_number was outside
   *  productScope. Each non-zero count means we avoided auto-creating an
   *  insert_only pp that would have leaked from a sibling set. */
  phase3FilteredByScope: number;
  catalogCards: number;
  durationMs: number;
  setName: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Normalize a player name for matching across CH + our players table.
 * Strips diacritics (Dončić → Doncic), lowercases, trims. No punctuation
 * stripping — "A.J." and "AJ" stay distinct; surface those via skippedPlayers
 * and let the admin fix the player row rather than silently collide.
 */
function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pull a trailing "/N" print run off a CH variant string.
 *   "Red Refractor /5"      → { name: "Red Refractor", printRun: 5 }
 *   "Black/White Refractor" → { name: "Black/White Refractor", printRun: null }  (no trailing digits)
 *   "Gold"                  → { name: "Gold", printRun: null }
 */
function parseVariant(variant: string): { name: string; printRun: number | null } {
  const m = variant.match(/^(.*?)\s*\/(\d+)\s*$/);
  if (!m) return { name: variant.trim(), printRun: null };
  const printRun = parseInt(m[2], 10);
  return { name: m[1].trim(), printRun: Number.isFinite(printRun) ? printRun : null };
}

function isShortPrint(variant: string, printRun: number | null): boolean {
  if (/\bSP\b/i.test(variant)) return true;
  if (/SuperFractor/i.test(variant)) return true;
  if (printRun != null && printRun <= 99) return true;
  return false;
}

// ── Main ──────────────────────────────────────────────────────────────────────

/**
 * Replace a product's `player_product_variants` with one row per matching
 * `ch_set_cache` entry, pre-linked via `cardhedger_card_id`.
 *
 * Requires `products.ch_set_name` to be set and `ch_set_cache` to have rows
 * for that set (run "Refresh CH Catalog" first).
 *
 * Non-destructive across other products — only touches variants whose
 * `player_product_id` belongs to this product.
 */
export async function hydrateVariantsFromCatalog(productId: string): Promise<HydrateResult> {
  const started = Date.now();

  // 1. Load product + ch_set_name + sport_id (needed for Phase 3 player auto-create)
  const { data: product, error: productErr } = await supabaseAdmin
    .from('products')
    .select('id, ch_set_name, sport_id')
    .eq('id', productId)
    .single();

  if (productErr) throw new Error(`Product lookup failed: ${productErr.message}`);
  if (!product) throw new Error('Product not found');

  const setName = product.ch_set_name as string | null;
  if (!setName) {
    throw new Error(
      "Product has no ch_set_name. Set it via the 'Find on CH' widget on the product form, " +
        "then click 'Refresh CH Catalog' before hydrating.",
    );
  }

  const sportId = product.sport_id as string | null;
  if (!sportId) {
    throw new Error(
      'Product has no sport_id — cannot auto-create players. Fix the product row first.',
    );
  }

  // 2. Load catalog (already paginates correctly per PR #4)
  const index = await loadCatalogIndex(setName);
  if (index.cards.length === 0) {
    throw new Error(
      `ch_set_cache is empty for "${setName}". Click 'Refresh CH Catalog' first.`,
    );
  }

  // 3. Load this product's player_products with joined player names AND the
  //    per-player checklist_card_numbers persisted at import time. Paginate —
  //    PostgREST caps responses at 1000 rows by default. Same-family bug as
  //    PR #4/#6.
  const PP_PAGE = 1000;
  type PPRow = {
    id: string;
    player: { name: string } | null;
    checklist_card_numbers: string[] | null;
  };
  const playerProducts: PPRow[] = [];
  for (let offset = 0; ; offset += PP_PAGE) {
    const { data, error: ppErr } = await supabaseAdmin
      .from('player_products')
      .select('id, checklist_card_numbers, player:players(name)')
      .eq('product_id', productId)
      // Gotcha #14: .range() pagination without a stable sort repeats rows on one
      // page and silently drops others. Do not remove this .order().
      .order('id')
      .range(offset, offset + PP_PAGE - 1);
    if (ppErr) throw new Error(`player_products load failed: ${ppErr.message}`);
    if (!data || data.length === 0) break;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    playerProducts.push(...(data as any));
    if (data.length < PP_PAGE) break;
  }

  // Derived productScope: union of every checklist_card_numbers entry across
  // this product's scoped pps. Acts as the safety net for unscoped pps (auto-
  // created insert subjects + legacy null-checklist rows) so they can't pull
  // cards from a sibling set sharing the same ch_set_name (e.g. Topps Series 1
  // vs Series 2 both live under "2025 Topps Baseball" in CH's catalog).
  //
  // Empty scope = no checklist data has been imported yet for this product;
  // fall back to permissive behavior so brand-new products before first parse
  // still hydrate as they did before this fix.
  const productScope = new Set<string>();
  for (const pp of playerProducts) {
    for (const n of pp.checklist_card_numbers ?? []) {
      productScope.add(n);
    }
  }
  const productScopePredicate: (cardNumber: string) => boolean =
    productScope.size > 0 ? n => productScope.has(n) : () => true;

  // Build a per-player attach predicate. checklist_card_numbers carries the
  // truth from the import-checklist parser:
  //   - populated array → only attach CH variants whose card_number is in the
  //     set. This is what scopes Topps S1 vs S2 when they share a ch_set_name.
  //   - null/empty → fall back to productScope. Pre-2026-05-10 behavior here
  //     was `() => true`, which leaked sibling-set cards through Phase 3 auto-
  //     created pps. See docs/plans/2026-05-10-topps-series-split.md.
  const attachPredicateByPpId = new Map<string, (cardNumber: string) => boolean>();
  for (const pp of playerProducts) {
    const nums = pp.checklist_card_numbers;
    if (nums && nums.length > 0) {
      const numSet = new Set(nums);
      attachPredicateByPpId.set(pp.id, n => numSet.has(n));
    } else {
      attachPredicateByPpId.set(pp.id, productScopePredicate);
    }
  }

  // Build normalizedName → player_product_id map
  const nameToPpId = new Map<string, string>();
  for (const pp of playerProducts) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const playerName = (pp as any).player?.name as string | undefined;
    if (!playerName) continue;
    nameToPpId.set(normalizeName(playerName), pp.id);
  }

  // 3.5. Phase 3: auto-create missing players + player_products from CH catalog.
  //      For every CH row whose normalized player_name isn't in nameToPpId, add
  //      a `players` row (upserted on (name, sport_id) so it's safe against
  //      existing players from other products) and a `player_products` row
  //      linking to this product. After this block, every CH-listed player
  //      should have a ppId — skippedPlayers should stay empty in practice.
  //
  //      Dedupe missing names by normalized form so "Luka Dončić" and
  //      "Luka Doncic" in the same catalog don't create two player rows.
  //
  //      Pre-filter by productScopePredicate so we don't auto-create players
  //      whose only CH appearances are out-of-scope rows (e.g. a Series 2-only
  //      player when hydrating a Series 1 product). This is the discovery-side
  //      defense; the attach-phase predicate is the second layer below.
  const missingPlayerNames = new Map<string, string>(); // normalized → first-seen CH name
  let phase3FilteredByScope = 0;
  for (const c of index.cards) {
    if (!productScopePredicate(c.number ?? '')) {
      phase3FilteredByScope++;
      continue;
    }
    const chName = c.player_name?.trim();
    if (!chName) continue;
    const norm = normalizeName(chName);
    if (!nameToPpId.has(norm) && !missingPlayerNames.has(norm)) {
      missingPlayerNames.set(norm, chName);
    }
  }

  let autoCreatedPlayers = 0;
  let autoCreatedPlayerProducts = 0;

  if (missingPlayerNames.size > 0) {
    const playerRows = Array.from(missingPlayerNames.values()).map(name => ({
      name,
      sport_id: sportId,
    }));

    const { data: upsertedPlayers, error: pErr } = await supabaseAdmin
      .from('players')
      .upsert(playerRows, { onConflict: 'name,sport_id' })
      .select('id, name');
    if (pErr) throw new Error(`Player auto-create failed: ${pErr.message}`);
    autoCreatedPlayers = upsertedPlayers?.length ?? 0;

    // Auto-created from CH catalog means: player appears in CH but NOT in our
    // parsed checklist. By definition these are insert subjects (legends on
    // throwback inserts, multi-player inserts, etc.) — not base slots. Mark
    // insert_only=true so they don't inflate slot-eligible counts and don't
    // get pricing slots in the engine. They still exist as player_product
    // rows so variant rows from inserts can attach for chase-card lookups.
    const ppRows = (upsertedPlayers ?? []).map(p => ({
      player_id: p.id,
      product_id: productId,
      insert_only: true,
    }));

    const { data: upsertedPPs, error: ppErr } = await supabaseAdmin
      .from('player_products')
      .upsert(ppRows, { onConflict: 'player_id,product_id' })
      .select('id, player:players(name)');
    if (ppErr) throw new Error(`player_product auto-create failed: ${ppErr.message}`);
    autoCreatedPlayerProducts = upsertedPPs?.length ?? 0;

    for (const pp of upsertedPPs ?? []) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pName = (pp as any).player?.name as string | undefined;
      if (!pName) continue;
      nameToPpId.set(normalizeName(pName), pp.id);
      // Belt-and-suspenders: even though Phase 3 discovery pre-filters by
      // productScope above, also register productScopePredicate for the auto-
      // created pp so the attach phase has an explicit predicate and won't
      // fall through the `if (predicate && ...)` guard at the attach site.
      attachPredicateByPpId.set(pp.id, productScopePredicate);
    }
  }

  // 4. Walk catalog rows → build variant inserts + skip list
  // The generated Insert type instead of Record<string, unknown>: the shape is
  // fully known here, and this way a renamed or dropped column fails the build
  // rather than the insert.
  const variantRows: Database['public']['Tables']['player_product_variants']['Insert'][] = [];
  const skippedCounts = new Map<string, number>();
  let scopedOutByCardNumber = 0;

  for (const c of index.cards) {
    const chName = c.player_name?.trim();
    if (!chName) continue; // catalog hygiene: skip rows with no player

    const ppId = nameToPpId.get(normalizeName(chName));
    if (!ppId) {
      skippedCounts.set(chName, (skippedCounts.get(chName) ?? 0) + 1);
      continue;
    }

    // Scope by checklist_card_numbers when available. This is what prevents
    // S1 cards from attaching to the S2 product (and vice versa) when they
    // share a ch_set_name. Predicate returns true for legacy player_products
    // that have null checklist_card_numbers (permissive match).
    const predicate = attachPredicateByPpId.get(ppId);
    if (predicate && !predicate(c.number ?? '')) {
      scopedOutByCardNumber++;
      continue;
    }

    const { name: variantName, printRun } = parseVariant(c.variant ?? '');

    variantRows.push({
      player_product_id: ppId,
      variant_name: variantName || 'Base',
      cardhedger_card_id: c.card_id,
      card_number: c.number || null,
      hobby_sets: 1,
      bd_only_sets: 0,
      is_sp: isShortPrint(c.variant ?? '', printRun),
      print_run: resolvePrintRun(variantName, printRun),
      match_confidence: 1.0,
      match_tier: 'ch-native',
    });
  }

  // 5. Delete existing variants for this product's player_products.
  //    Chunk the .in() list — a 1000-UUID IN clause blows past PostgREST's URL
  //    length limit (~8KB) and returns 400 Bad Request. 200 UUIDs per chunk
  //    keeps us safely under that ceiling.
  const ppIds = playerProducts.map(pp => pp.id);
  const DELETE_CHUNK = 200;
  let deletedCount = 0;
  for (let i = 0; i < ppIds.length; i += DELETE_CHUNK) {
    const slice = ppIds.slice(i, i + DELETE_CHUNK);
    const { count, error: delErr } = await supabaseAdmin
      .from('player_product_variants')
      .delete({ count: 'exact' })
      .in('player_product_id', slice);
    if (delErr) {
      throw new Error(
        `Variant delete failed at ppId offset ${i} (chunk size ${slice.length}): ${delErr.message}`,
      );
    }
    deletedCount += count ?? 0;
  }

  // 6. Batch insert (500 at a time to stay inside Supabase limits)
  const BATCH = 500;
  let insertedCount = 0;
  for (let i = 0; i < variantRows.length; i += BATCH) {
    const slice = variantRows.slice(i, i + BATCH);
    const { error: insErr } = await supabaseAdmin
      .from('player_product_variants')
      .insert(slice);
    if (insErr) {
      throw new Error(`Variant insert failed at offset ${i}: ${insErr.message}`);
    }
    insertedCount += slice.length;
  }

  // 7. Summary
  const skippedPlayers = Array.from(skippedCounts.entries())
    .map(([playerName, catalogRows]) => ({ playerName, catalogRows }))
    .sort((a, b) => b.catalogRows - a.catalogRows);

  return {
    insertedCount,
    deletedCount,
    skippedPlayers,
    autoCreatedPlayers,
    autoCreatedPlayerProducts,
    scopedOutByCardNumber,
    productScopeSize: productScope.size,
    phase3FilteredByScope,
    catalogCards: index.cards.length,
    durationMs: Date.now() - started,
    setName,
  };
}
