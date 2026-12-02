import { NextRequest, NextResponse } from 'next/server';
import { checkRole } from '@/lib/auth';
import { parseSetchecklistsCsv } from '@/lib/checklist-parser';
import { computePlayerAggregates, type SectionInput } from '@/lib/checklist-aggregates';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * POST { productId, checklistUrl } → fetch the setchecklists CSV, parse it, and
 * import it into an existing (inactive) product.
 *
 * This exists because Prepare already downloaded this exact file and threw it
 * away: `probeChecklist` did `res.text()` to count rows and returned only the
 * count. Without this route the admin had to download the CSV by hand and
 * upload it back to a server that already had it.
 *
 * Re-fetches server-side rather than round-tripping the body through the
 * browser — the file is ~240 KB and setchecklists is fast, so shipping it to
 * the client and back costs more than fetching it twice.
 *
 * DELIBERATELY A SEPARATE STEP FROM CREATE. Brody's call: the admin sees the
 * row count on the button before anything is written. A roster is low-risk
 * (the product is inactive and unpriced), but the count is the last cheap
 * moment to notice that a checklist is for the wrong set.
 *
 * ODDS ARE NOT IMPORTED HERE. The sibling `-odds.csv` carries print runs and
 * parallels, and the site marks some odds as "Estimated"/derived rather than
 * published. Odds feed hobby_odds -> PYP and the EV money path — the code path
 * that produced the Austin Reaves blowup — so they stay a separate, explicitly
 * reviewed import with their own accuracy bar.
 */

/** Cards per POST to the import writer. See the chunking note below. */
const CHUNK_CARDS = 900;

/**
 * Sets-per-case for every section.
 *
 * 1 hobby / 0 BD, matching the Upper Deck URL importer's default. This is a
 * placeholder, not a measurement: real per-section pull rates arrive with the
 * odds import. It is deliberately uniform so that a wrong number is obviously
 * uniform rather than looking like real per-section data.
 */
const DEFAULT_HOBBY_SETS = 1;
const DEFAULT_BD_SETS = 0;

export async function POST(req: NextRequest) {
  const auth = await checkRole('admin', 'contributor');
  if (!auth) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  let body: { productId?: unknown; checklistUrl?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Body must be JSON' }, { status: 400 });
  }

  const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
  const checklistUrl = typeof body.checklistUrl === 'string' ? body.checklistUrl.trim() : '';
  if (!productId) return NextResponse.json({ error: 'productId required' }, { status: 400 });

  // Only our own source. A caller-supplied URL that could point anywhere would
  // make this a request-forwarding surface.
  if (!/^https:\/\/setchecklists\.com\/[A-Za-z0-9/-]+\.csv$/.test(checklistUrl)) {
    return NextResponse.json(
      { error: 'checklistUrl must be a setchecklists.com .csv URL' },
      { status: 400 },
    );
  }

  // 1. Fetch + parse.
  let csv: string;
  try {
    const res = await fetch(checklistUrl, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) {
      return NextResponse.json(
        { error: `checklist fetch failed: HTTP ${res.status}` },
        { status: 502 },
      );
    }
    csv = await res.text();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'checklist fetch failed';
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  let sections: SectionInput[];
  let parsedName = '';
  try {
    const parsed = parseSetchecklistsCsv(csv);
    parsedName = parsed.productName;
    sections = parsed.sections.map(s => ({
      sectionName: s.sectionName,
      hobbySets: DEFAULT_HOBBY_SETS,
      bdSets: DEFAULT_BD_SETS,
      cards: s.cards,
    }));
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'checklist parse failed';
    return NextResponse.json({ error: msg }, { status: 422 });
  }

  const totalCards = sections.reduce((n, s) => n + s.cards.length, 0);
  if (totalCards === 0) {
    return NextResponse.json({ error: 'checklist parsed to 0 cards' }, { status: 422 });
  }

  // 2. Aggregates over the FULL dataset, before chunking.
  //
  // The import writer recomputes these from whatever sections it receives
  // unless given an override, so a chunked import without this would compute
  // each player's totals from one slice and the last chunk would win. Its own
  // header documents the contract; this is the server-side half of it.
  const playersOverride = computePlayerAggregates(sections);

  // 3. Forward to the existing writer, chunked.
  //
  // Self-POST rather than extracting the writer: that route already accepts
  // `Authorization: Bearer ${CRON_SECRET}` for exactly this server-to-server
  // case, and duplicating ~150 lines of player/variant upsert logic is how the
  // two copies drift. Must target NEXT_PUBLIC_APP_URL and not req.url —
  // Vercel invokes us at the *.vercel.app host, which sits behind Deployment
  // Protection, so a self-call to req.url hits a 401 SSO challenge (the same
  // trap documented for the pricing cron fan-out).
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://www.getbreakiq.com')
    .replace(/\/$/, '')
    .replace('://getbreakiq.com', '://www.getbreakiq.com');
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'CRON_SECRET not configured' }, { status: 500 });
  }

  const chunks: SectionInput[][] = [];
  let current: SectionInput[] = [];
  let currentCards = 0;
  for (const s of sections) {
    // A single section larger than the chunk budget goes alone rather than
    // being split: splitting a section would send the same sectionName twice
    // and the writer's variant dedupe would then do the work for no benefit.
    if (currentCards > 0 && currentCards + s.cards.length > CHUNK_CARDS) {
      chunks.push(current);
      current = [];
      currentCards = 0;
    }
    current.push(s);
    currentCards += s.cards.length;
  }
  if (current.length > 0) chunks.push(current);

  let playersCreated = 0;
  let playerProductsCreated = 0;
  let variantsCreated = 0;
  let variantsSkipped = 0;

  for (let i = 0; i < chunks.length; i++) {
    const res = await fetch(`${base}/api/admin/import-checklist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ productId, sections: chunks[i], playersOverride }),
      redirect: 'manual',
      signal: AbortSignal.timeout(120_000),
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      // Report which chunk failed and what landed before it. A partial import
      // is recoverable (the writer is dedupe-aware, so re-running skips what
      // exists) but silently reporting success would not be.
      return NextResponse.json(
        {
          error:
            typeof json?.error === 'string'
              ? json.error
              : `import chunk ${i + 1}/${chunks.length} failed: HTTP ${res.status}`,
          chunksCompleted: i,
          chunkCount: chunks.length,
          playersCreated,
          variantsCreated,
        },
        { status: 502 },
      );
    }
    playersCreated += Number(json?.playersCreated ?? 0);
    playerProductsCreated += Number(json?.playerProductsCreated ?? 0);
    variantsCreated += Number(json?.variantsCreated ?? 0);
    variantsSkipped += Number(json?.variantsSkippedAsDuplicates ?? 0);
  }

  return NextResponse.json({
    ok: true,
    checklistName: parsedName,
    sections: sections.length,
    cards: totalCards,
    rosterPlayers: playersOverride.length,
    chunkCount: chunks.length,
    playersCreated,
    playerProductsCreated,
    variantsCreated,
    variantsSkipped,
  });
}
