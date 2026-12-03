import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getPlayer90DayStats } from '@/lib/cardhedger';

export const dynamic = 'force-dynamic';
// Cold-cache fetch for a 250-player roster runs ~250 player batches × 3
// parallel grade calls each. With concurrency=5 (15 simultaneous CH calls)
// and ~1s per call, total runtime is ~50s — but we keep the budget at 300s
// so a slow-CH day doesn't trip the timeout.
export const maxDuration = 300;

const TTL_MS = 24 * 60 * 60 * 1000; // 24h
const MIN_RAW_SALES_FOR_HISTORY = 3; // below this, treat as data-light
const CONCURRENCY = 5;

interface SnapshotRow {
  player_product_id: string;
  has_history: boolean;
  raw_avg_90d: number | null;
  psa9_avg_90d: number | null;
  psa10_avg_90d: number | null;
  raw_sales_90d: number | null;
  psa9_sales_90d: number | null;
  psa10_sales_90d: number | null;
}

/**
 * A `pre_release_player_snapshots` row as cached: the snapshot payload plus
 * the TTL stamp the freshness check below reads.
 */
type CachedSnapshotRow = SnapshotRow & { fetched_at: string };

// Raw shapes of the product and roster selects below. supabase-js infers an
// embedded relation as an array from the select string (which carries no
// cardinality), but PostgREST returns a single object for a many-to-one
// embed — hence `product.sport?.name` and `r.player?.name`.
type PreReleaseProductRow = {
  id: string;
  lifecycle_status: string | null;
  sport: { name: string | null } | null;
};

type RosterRow = {
  id: string;
  player: { id: string; name: string | null; is_rookie: boolean | null } | null;
};

/**
 * Pre-release player snapshots.
 *
 * For each player on a pre-release product's checklist, returns a snapshot of
 * what their existing cards do on the secondary market today. Rookies are
 * deliberately skipped (per product spec — stay data-light for first-year
 * cards).
 *
 * Cached per player_product with a 24h TTL. Cold cache for a 100-player
 * product runs at ~5 concurrent CH calls and finishes well under 60s.
 *
 * POST { productId: string }
 * → { snapshots: SnapshotRow[] }
 */
export async function POST(req: Request) {
  try {
    const { productId } = await req.json();
    if (!productId) {
      return NextResponse.json({ error: 'productId required' }, { status: 400 });
    }

    // Resolve product (need sport name for CH search) + roster
    const { data: productRow } = await supabaseAdmin
      .from('products')
      .select('id, lifecycle_status, sport:sports(name)')
      .eq('id', productId)
      .single();
    if (!productRow) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }
    const product = productRow as unknown as PreReleaseProductRow;
    if (product.lifecycle_status !== 'pre_release') {
      // Endpoint is pre-release-only — once a product is live, the regular
      // pricing engine takes over.
      return NextResponse.json({ snapshots: [] });
    }
    const sportName = product.sport?.name ?? undefined;

    const { data: rosterRows } = await supabaseAdmin
      .from('player_products')
      .select('id, player:players(id, name, is_rookie)')
      .eq('product_id', productId);

    if (!rosterRows?.length) {
      return NextResponse.json({ snapshots: [] });
    }

    const roster = rosterRows as unknown as RosterRow[];

    // Pull existing fresh cache rows in one query
    const ppIds = roster.map(r => r.id);
    const { data: cached } = await supabaseAdmin
      .from('pre_release_player_snapshots')
      .select('*')
      .in('player_product_id', ppIds);
    const cacheByPP = new Map<string, CachedSnapshotRow>();
    for (const row of (cached ?? []) as unknown as CachedSnapshotRow[]) cacheByPP.set(row.player_product_id, row);

    const cutoff = Date.now() - TTL_MS;
    const stale: typeof roster = [];
    const results: SnapshotRow[] = [];

    for (const r of roster) {
      const c = cacheByPP.get(r.id);
      if (c && new Date(c.fetched_at).getTime() > cutoff) {
        results.push({
          player_product_id: r.id,
          has_history: c.has_history,
          raw_avg_90d: c.raw_avg_90d,
          psa9_avg_90d: c.psa9_avg_90d,
          psa10_avg_90d: c.psa10_avg_90d,
          raw_sales_90d: c.raw_sales_90d,
          psa9_sales_90d: c.psa9_sales_90d,
          psa10_sales_90d: c.psa10_sales_90d,
        });
        continue;
      }
      stale.push(r);
    }

    // Hit CH for stale rows in parallel (capped concurrency).
    if (stale.length > 0) {
      const fresh = await runWithConcurrency(stale, CONCURRENCY, async (r) => {
        const player = r.player;
        const playerName: string = player?.name ?? '';
        const isRookie: boolean = !!player?.is_rookie;

        // Rookies skip the CH lookup entirely — first-year cards mostly don't
        // exist yet, and querying for "Wemby" pre-2023 returned college noise.
        if (isRookie || !playerName.trim()) {
          return {
            player_product_id: r.id,
            has_history: false,
            raw_avg_90d: null,
            psa9_avg_90d: null,
            psa10_avg_90d: null,
            raw_sales_90d: null,
            psa9_sales_90d: null,
            psa10_sales_90d: null,
          } as SnapshotRow;
        }

        try {
          const stats = await getPlayer90DayStats(playerName, sportName);
          const rawSales = stats.raw.sales;
          const hasHistory = rawSales >= MIN_RAW_SALES_FOR_HISTORY;
          return {
            player_product_id: r.id,
            has_history: hasHistory,
            raw_avg_90d: hasHistory && stats.raw.avg != null ? Number(stats.raw.avg.toFixed(2)) : null,
            psa9_avg_90d: stats.psa9.sales > 0 && stats.psa9.avg != null ? Number(stats.psa9.avg.toFixed(2)) : null,
            psa10_avg_90d: stats.psa10.sales > 0 && stats.psa10.avg != null ? Number(stats.psa10.avg.toFixed(2)) : null,
            raw_sales_90d: hasHistory ? rawSales : null,
            psa9_sales_90d: stats.psa9.sales > 0 ? stats.psa9.sales : null,
            psa10_sales_90d: stats.psa10.sales > 0 ? stats.psa10.sales : null,
          } as SnapshotRow;
        } catch (err) {
          console.error('[pre-release/player-snapshots] CH error for', playerName, err);
          return {
            player_product_id: r.id,
            has_history: false,
            raw_avg_90d: null,
            psa9_avg_90d: null,
            psa10_avg_90d: null,
            raw_sales_90d: null,
            psa9_sales_90d: null,
            psa10_sales_90d: null,
          } as SnapshotRow;
        }
      });

      // Persist to cache (upsert).
      const upserts = fresh.map(s => ({
        player_product_id: s.player_product_id,
        has_history: s.has_history,
        raw_avg_90d: s.raw_avg_90d,
        psa9_avg_90d: s.psa9_avg_90d,
        psa10_avg_90d: s.psa10_avg_90d,
        raw_sales_90d: s.raw_sales_90d,
        psa9_sales_90d: s.psa9_sales_90d,
        psa10_sales_90d: s.psa10_sales_90d,
        fetched_at: new Date().toISOString(),
      }));
      if (upserts.length > 0) {
        const { error: upErr } = await supabaseAdmin
          .from('pre_release_player_snapshots')
          .upsert(upserts, { onConflict: 'player_product_id' });
        if (upErr) console.error('[pre-release/player-snapshots] upsert failed:', upErr);
      }

      results.push(...fresh);
    }

    return NextResponse.json({ snapshots: results });
  } catch (err) {
    console.error('[pre-release/player-snapshots]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 },
    );
  }
}

/** Cap parallelism so we don't hammer CH or saturate the function's network slots. */
async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (true) {
      const idx = next++;
      if (idx >= items.length) return;
      out[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return out;
}
