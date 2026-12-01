// Read-side rollups for breaker storefront asks, for /admin/market-delta.
//
// Pure cache read — no Shopify calls, no CardHedger. The nightly cron and the
// admin button are what populate `breaker_slot_asks`.

import { supabaseAdmin } from '@/lib/supabase';

export interface AskBoardSlot {
  slotType: 'team' | 'player' | 'other';
  slotLabel: string;
  askPrice: number;
  isAvailable: boolean | null;
  resolvedTeam: string | null;
  resolvedPlayerId: string | null;
  observationId: string | null;
}

export interface AskBoard {
  shop: string;
  breakRef: string;
  breakTitle: string;
  breakUrl: string | null;
  configuration: string | null;
  sport: string | null;
  matchedProductId: string | null;
  matchedProductName: string | null;
  observedAt: string;
  slots: AskBoardSlot[];
  /** Sum of every slot ask — what the breaker wants for the whole case. */
  boardTotal: number;
  minAsk: number;
  maxAsk: number;
  claimedSlots: number;
  resolvedSlots: number;
  projectedSlots: number;
}

export interface BreakerAskStats {
  boards: AskBoard[];
  shops: number;
  slotsPriced: number;
  /** Observations from shop ingest that are still live (the thing Market Delta can use). */
  liveObservations: number;
  /** Total rows ever recorded — the depth of the market series. */
  totalAskRows: number;
  lastPullAt: string | null;
}

interface AskRow {
  shop: string;
  break_ref: string;
  break_title: string;
  break_url: string | null;
  configuration: string | null;
  sport: string | null;
  slot_type: 'team' | 'player' | 'other';
  slot_label: string;
  ask_price: number | string;
  is_available: boolean | null;
  matched_product_id: string | null;
  resolved_team: string | null;
  resolved_player_id: string | null;
  observation_id: string | null;
  observed_at: string;
  products: { name: string } | null;
}

/**
 * The most recent pull for each break currently on a shop's board.
 *
 * `breaker_slot_asks` is append-only (one row per slot per pull — that is the
 * sell-through curve), so a naive read would return every historical copy of
 * every slot. We want the latest snapshot per break: group by break, keep the
 * rows whose `observed_at` equals that break's newest.
 */
export async function getBreakerAskStats(windowDays = 14): Promise<BreakerAskStats> {
  const since = new Date(Date.now() - windowDays * 24 * 3600 * 1000).toISOString();

  const { data, error } = await supabaseAdmin
    .from('breaker_slot_asks')
    .select(
      'shop, break_ref, break_title, break_url, configuration, sport, slot_type, slot_label, ' +
        'ask_price, is_available, matched_product_id, resolved_team, resolved_player_id, ' +
        'observation_id, observed_at, products(name)'
    )
    .gte('observed_at', since)
    // Stable secondary key so pagination-free reads stay deterministic
    // (CLAUDE.md gotcha #14 in spirit — never rely on heap order).
    .order('observed_at', { ascending: false })
    .order('slot_label', { ascending: true })
    .limit(5000);

  if (error) throw error;
  const rows = (data ?? []) as unknown as AskRow[];

  // Newest observed_at per break.
  const newestByBreak = new Map<string, string>();
  for (const r of rows) {
    const key = `${r.shop}::${r.break_ref}`;
    const current = newestByBreak.get(key);
    if (!current || r.observed_at > current) newestByBreak.set(key, r.observed_at);
  }

  const byBreak = new Map<string, AskBoard>();
  let slotsPriced = 0;

  for (const r of rows) {
    const key = `${r.shop}::${r.break_ref}`;
    if (r.observed_at !== newestByBreak.get(key)) continue;

    const price = Number(r.ask_price);
    let board = byBreak.get(key);
    if (!board) {
      board = {
        shop: r.shop,
        breakRef: r.break_ref,
        breakTitle: r.break_title,
        breakUrl: r.break_url,
        configuration: r.configuration,
        sport: r.sport,
        matchedProductId: r.matched_product_id,
        matchedProductName: r.products?.name ?? null,
        observedAt: r.observed_at,
        slots: [],
        boardTotal: 0,
        minAsk: price,
        maxAsk: price,
        claimedSlots: 0,
        resolvedSlots: 0,
        projectedSlots: 0,
      };
      byBreak.set(key, board);
    }

    board.slots.push({
      slotType: r.slot_type,
      slotLabel: r.slot_label,
      askPrice: price,
      isAvailable: r.is_available,
      resolvedTeam: r.resolved_team,
      resolvedPlayerId: r.resolved_player_id,
      observationId: r.observation_id,
    });
    board.boardTotal += price;
    if (price < board.minAsk) board.minAsk = price;
    if (price > board.maxAsk) board.maxAsk = price;
    if (r.is_available === false) board.claimedSlots++;
    if (r.resolved_team || r.resolved_player_id) board.resolvedSlots++;
    if (r.observation_id) board.projectedSlots++;
    slotsPriced++;
  }

  const boards = [...byBreak.values()].sort((a, b) => b.boardTotal - a.boardTotal);
  for (const b of boards) b.slots.sort((x, y) => y.askPrice - x.askPrice);

  // Live observations from the shop ingest specifically — the subset of
  // market_observations that Market Delta and the consumer side-by-side can
  // actually use right now.
  const nowIso = new Date().toISOString();
  const { count: liveObservations } = await supabaseAdmin
    .from('market_observations')
    .select('id', { count: 'exact', head: true })
    .eq('observation_type', 'asking_price')
    .like('source_user_id', 'breaker-asks:%')
    .is('superseded_at', null)
    .gt('expires_at', nowIso);

  const { count: totalAskRows } = await supabaseAdmin
    .from('breaker_slot_asks')
    .select('id', { count: 'exact', head: true });

  return {
    boards,
    shops: new Set(boards.map(b => b.shop)).size,
    slotsPriced,
    liveObservations: liveObservations ?? 0,
    totalAskRows: totalAskRows ?? 0,
    lastPullAt: boards.length > 0 ? boards[0].observedAt : null,
  };
}
