// Fill break_feed_gap_probes: for every coverage gap on the board, ask whether
// it could be onboarded at all.
//
// The question this answers is the one the Break Feed raised and didn't close:
// Prepare was the only way to find out that CardHedger has nothing for a
// product, so every dead end cost a click and a 60s round trip. Probing the
// whole board on the nightly cron turns that into a column.
//
// Runs AFTER refreshBreakFeed in the same cron, because the gap list is
// derived from the rows that refresh just wrote.

import { supabaseAdmin } from './supabase';
import { groupGaps, type GapSourceRow } from './break-feed-gaps';
import { probeGap } from './break-feed-prepare';

export interface ProbeSweepSummary {
  gapsFound: number;
  probed: number;
  chUsable: number;
  chEmpty: number;
  chMissing: number;
  checklistFound: number;
  errors: number;
  pruned: number;
  durationMs: number;
}

/** Two third parties, serial-ish on purpose. Neither has a published rate
 *  limit and we are a guest on both; 4 at a time clears ~40 gaps in well under
 *  the cron's remaining budget without leaning on anyone. */
const CONCURRENCY = 4;

/** A probe older than this for a phrase still on the board gets refreshed.
 *  Shorter than the cron's own period would mean re-probing every night for
 *  no reason; longer would let a CH catalog addition go unnoticed for days. */
const STALE_HOURS = 20;

/** Probes for phrases that have not been on the board for this long are
 *  dropped. The board turns over constantly and a probe for a break that ran
 *  three weeks ago is just noise in the table. */
const PRUNE_DAYS = 30;

async function runConcurrent<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results: T[] = [];
  let idx = 0;
  async function worker() {
    while (idx < tasks.length) {
      const i = idx++;
      results[i] = await tasks[i]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

/**
 * @param force  Re-probe every gap even if its probe is fresh. The admin
 *               button passes true — when a human clicks "Re-probe", they
 *               almost always mean "I think this changed", and honouring the
 *               staleness window would make the button appear to do nothing.
 */
export async function refreshGapProbes(force = false): Promise<ProbeSweepSummary> {
  const started = Date.now();

  const { data: breaks, error } = await supabaseAdmin
    .from('upcoming_breaks')
    .select('title, sport, price, spots_available, match_reason, matched_product_id')
    .is('disappeared_at', null)
    .is('matched_product_id', null)
    .limit(500);
  if (error) throw error;

  const gapRows = ((breaks ?? []) as GapSourceRow[]).filter(r => r.sport !== 'non_sports');
  const { ranked } = groupGaps(gapRows);

  // Skip phrases probed recently, unless forced.
  const cutoff = new Date(Date.now() - STALE_HOURS * 3600_000).toISOString();
  let fresh = new Set<string>();
  if (!force && ranked.length > 0) {
    const { data: existing } = await supabaseAdmin
      .from('break_feed_gap_probes')
      .select('phrase_key')
      .gte('probed_at', cutoff);
    fresh = new Set((existing ?? []).map(r => r.phrase_key as string));
  }
  const todo = ranked.filter(g => !fresh.has(g.phraseKey));

  const summary: ProbeSweepSummary = {
    gapsFound: ranked.length,
    probed: 0,
    chUsable: 0,
    chEmpty: 0,
    chMissing: 0,
    checklistFound: 0,
    errors: 0,
    pruned: 0,
    durationMs: 0,
  };

  const rows = await runConcurrent(
    todo.map(gap => async () => {
      try {
        const p = await probeGap(gap.phrase, gap.sport);
        if (p.error) summary.errors++;
        if (!p.chSetName) summary.chMissing++;
        else if ((p.chCardCount ?? 0) > 1) summary.chUsable++;
        else if (p.chCardCount !== null) summary.chEmpty++;
        if (p.checklist.available) summary.checklistFound++;
        summary.probed++;
        return {
          phrase_key: gap.phraseKey,
          phrase: gap.phrase,
          sport: gap.sport,
          ch_set_name: p.chSetName,
          ch_card_count: p.chCardCount,
          ch_candidate_count: p.chCandidates.length,
          checklist_available: p.checklist.available,
          checklist_cards: p.checklist.cards,
          checklist_url: p.checklist.checklistUrl,
          error: p.error,
          probed_at: new Date().toISOString(),
        };
      } catch (err) {
        // One bad phrase must not abort the sweep — the whole point is that
        // the board is probed before anyone looks at it.
        summary.errors++;
        return {
          phrase_key: gap.phraseKey,
          phrase: gap.phrase,
          sport: gap.sport,
          ch_set_name: null,
          ch_card_count: null,
          ch_candidate_count: 0,
          checklist_available: false,
          checklist_cards: null,
          checklist_url: null,
          error: err instanceof Error ? err.message : 'probe failed',
          probed_at: new Date().toISOString(),
        };
      }
    }),
    CONCURRENCY
  );

  if (rows.length > 0) {
    // 200-row chunks — well under Kong's URL cap, and upsert bodies are POST
    // payloads anyway, so this is only about keeping statements small.
    for (let i = 0; i < rows.length; i += 200) {
      const { error: upErr } = await supabaseAdmin
        .from('break_feed_gap_probes')
        .upsert(rows.slice(i, i + 200), { onConflict: 'phrase_key' });
      if (upErr) throw upErr;
    }
  }

  const pruneBefore = new Date(Date.now() - PRUNE_DAYS * 86400_000).toISOString();
  const { count: pruned } = await supabaseAdmin
    .from('break_feed_gap_probes')
    .delete({ count: 'exact' })
    .lt('probed_at', pruneBefore);
  summary.pruned = pruned ?? 0;

  summary.durationMs = Date.now() - started;
  return summary;
}

export interface GapProbeView {
  phrase_key: string;
  ch_set_name: string | null;
  ch_card_count: number | null;
  checklist_available: boolean;
  checklist_cards: number | null;
  checklist_url: string | null;
  error: string | null;
  probed_at: string;
}

/** Read the cache for the board. Pure read — never probes. */
export async function loadGapProbes(): Promise<Map<string, GapProbeView>> {
  const { data } = await supabaseAdmin
    .from('break_feed_gap_probes')
    .select(
      'phrase_key, ch_set_name, ch_card_count, checklist_available, checklist_cards, checklist_url, error, probed_at'
    );
  return new Map(((data ?? []) as GapProbeView[]).map(r => [r.phrase_key, r]));
}
