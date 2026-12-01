// Break-level clustering for market-delta aggregates.
//
// Extracted from app/admin/market-delta/page.tsx so it can be tested without
// rendering a page or touching Supabase — the same reason
// lib/observation-ranking.ts was pulled out from behind a `supabaseAdmin`
// import. Pure functions, no I/O.

/** Numeric median. Returns 0 for an empty list. */
export function median(nums: number[]): number {
  if (!nums.length) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export interface ClusterableRow {
  delta_pct: number;
  product_key: string;
  product_name: string;
  product_lifecycle?: string;
  /** Break identity. Callers fall back to the row's own id when unknown. */
  cluster_key: string;
}

export interface ClusteredRow {
  delta_pct: number;
  product_key: string;
  product_name: string;
  product_lifecycle?: string;
}

export interface ClusterResult {
  rows: ClusteredRow[];
  /** Independent pricing decisions — what a verdict should count. */
  clusterCount: number;
  /** Underlying slot asks — bigger, and not a sample size. */
  slotCount: number;
  /** Clusters holding more than one slot, i.e. genuinely clustered. */
  multiSlotClusters: number;
}

/**
 * Collapse slot-level deltas to ONE row per break.
 *
 * Slots inside a break are not independent observations. A 30-team board is
 * one breaker making one pricing decision and applying it across 30 teams;
 * counting it as 30 samples is clustered-sampling error, which both inflates
 * the apparent sample size and understates the variance. One verified shop
 * archive is 2,954 priced slots but only 88 pricing decisions — a 33x
 * difference, and the thesis verdict keys its confidence off exactly that
 * number.
 *
 * Median rather than mean within a break: a board's slot deltas are skewed by
 * its one chase team, and the median is the breaker's central tendency.
 *
 * A row whose cluster key is unknown becomes its own cluster. That is the
 * conservative reading, and it is forced on us: none of the 573 legacy
 * `/break-price` rows recorded which break it came from, so they cannot be
 * clustered retroactively. Only shop-sourced rows carry `break_ref`.
 */
export function clusterByBreak(rows: ClusterableRow[]): ClusterResult {
  const byCluster = new Map<string, ClusterableRow[]>();
  for (const r of rows) {
    const list = byCluster.get(r.cluster_key) ?? [];
    list.push(r);
    byCluster.set(r.cluster_key, list);
  }

  const out: ClusteredRow[] = [];
  let multiSlotClusters = 0;
  for (const group of byCluster.values()) {
    if (group.length > 1) multiSlotClusters++;
    out.push({
      delta_pct: median(group.map(g => g.delta_pct)),
      product_key: group[0].product_key,
      product_name: group[0].product_name,
      product_lifecycle: group[0].product_lifecycle,
    });
  }

  return {
    rows: out,
    clusterCount: byCluster.size,
    slotCount: rows.length,
    multiSlotClusters,
  };
}
