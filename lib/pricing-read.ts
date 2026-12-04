/**
 * lib/pricing-read.ts — shared cached read of the consumer pricing view.
 *
 * Extracted from `app/api/pricing/route.ts` so both the API route AND
 * server components can import the same `unstable_cache`-wrapped function
 * without going through an internal HTTP roundtrip.
 *
 * Behavior is identical to what the route had before the extraction:
 *
 *   - Fetches `player_products` (non-insert-only) for the productId.
 *   - Joins each row's pricing from `pricing_cache` (24h TTL on the table,
 *     30s in-memory cache via unstable_cache).
 *   - Skips the cross-product fallback path — that was never wired up
 *     through this code path; live + estimated pricing comes from
 *     pricing_cache only.
 *
 * Auth: this helper does NOT check auth. Callers must gate access.
 * The API route still calls `supabase.auth.getUser()` before invoking
 * this function. Server components called from authenticated route
 * groups (e.g. `app/(consumer)/...`) inherit middleware's session check.
 */

import { unstable_cache } from 'next/cache';
import { supabaseAdmin } from './supabase';
import { evOverrideFor } from './ev-override';
import { requiredEmbed, toPlayer, toPlayerProduct } from './types';
import type { PlayerWithPricing } from './types';

// Both builders below omit `jumboWeight`, `jumboSlotCost` and `jumboPerCase`,
// which `PlayerWithPricing` declares as required numbers — so those three are
// `undefined` at runtime on every row these functions return, while the
// sibling builders in lib/analysis.ts and lib/team-fair-value.ts do set all
// three to 0 alongside the other placeholders. That asymmetry reads as an
// oversight here, not a decision.
//
// The untyped Supabase client hid it: spreading a loosely-typed row widened
// the object enough that tsc could not see the three missing properties. With
// the Database generic the rows are precise and the gap is visible.
//
// It is left exactly as-is: this is a typing change, and the placeholders are
// overwritten by computeSlotPricing in lib/engine.ts before anything reads
// them, so changing them would alter runtime values for no stated reason. The
// omission is encoded in `CachedPlayerRow` instead of papered over, and the
// single assertion at each return is where the contract is broken on purpose.
// Raised as a follow-up rather than fixed here.
type CachedPlayerRow = Omit<
  PlayerWithPricing,
  'jumboWeight' | 'jumboSlotCost' | 'jumboPerCase'
>;


async function loadCachedRaw(productId: string): Promise<PlayerWithPricing[]> {
  const { data: playerProducts, error } = await supabaseAdmin
    .from('player_products')
    .select('*, player:players(*), buzz_score, breakerz_score, c_score')
    .eq('product_id', productId)
    .eq('insert_only', false)
    .order('id');

  if (error) throw error;
  if (!playerProducts?.length) return [];

  const ids = playerProducts.map(pp => pp.id);

  // Chunked .in() — 278+ UUIDs exceeds PostgREST's ~8KB URL limit.
  // See CLAUDE.md gotcha #11.
  const IN_CHUNK = 200;
  // Nullability here is the generated schema's, not a guess: every pricing_cache
  // column except `id` is nullable. Readers below already coalesce (`c?.ev_mid ?? 0`),
  // so carrying the nulls through changes nothing at runtime.
  const cached: {
    player_product_id: string | null;
    ev_low: number | null;
    ev_mid: number | null;
    ev_high: number | null;
    confidence: number | null;
  }[] = [];
  for (let i = 0; i < ids.length; i += IN_CHUNK) {
    const slice = ids.slice(i, i + IN_CHUNK);
    const { data, error: cErr } = await supabaseAdmin
      .from('pricing_cache')
      .select('player_product_id, ev_low, ev_mid, ev_high, confidence')
      .in('player_product_id', slice)
      .gt('expires_at', new Date().toISOString());
    if (cErr) throw cErr;
    if (data) cached.push(...data);
  }

  const cacheMap = new Map(cached.map(c => [c.player_product_id, c]));

  const players: CachedPlayerRow[] = playerProducts.map(pp => {
    const c = cacheMap.get(pp.id);
    // Manual override wins over the cached modeled EV. Flows through markup /
    // compression / pool weighting at render like any base EV.
    const override = evOverrideFor(pp);
    const evMid = override?.evMid ?? c?.ev_mid ?? 0;
    return {
      ...toPlayerProduct(pp),
      player: toPlayer(requiredEmbed(pp.player)),
      // HV is player-global now — source it off the player join, not the
      // legacy player_products column (2026-06-02 re-model).
      is_high_volatility: pp.player?.is_high_volatility ?? false,
      evLow: override?.evLow ?? c?.ev_low ?? 0,
      evMid,
      evHigh: override?.evHigh ?? c?.ev_high ?? 0,
      hobbyEVPerBox: evMid,
      hobbyWeight: 0, bdWeight: 0, hobbySlotCost: 0, bdSlotCost: 0,
      totalCost: 0, hobbyPerCase: 0, bdPerCase: 0, maxPay: 0,
      pricingSource: override ? 'override' as const : c ? 'cached' as const : 'none' as const,
      confidence: override ? null : c?.confidence ?? null,
    };
  });

  return players as PlayerWithPricing[];
}

/**
 * Per-productId 30s cache for the consumer pricing view.
 *
 * The underlying `pricing_cache` table is rewritten by:
 *   - `/api/cron/refresh-pricing` (nightly fan-out, ~6h cadence)
 *   - `POST /api/admin/refresh-product-pricing` (admin button, on-demand)
 *
 * 30s in-memory cache means consecutive requests within that window
 * skip the DB read entirely. Cache key includes productId so different
 * products don't collide. Tag is per-product so a future invalidation
 * hook can bust via `revalidateTag` if we wire it up.
 */

export async function loadCached(productId: string): Promise<PlayerWithPricing[]> {
  return unstable_cache(
    () => loadCachedRaw(productId),
    ['pricing-cache-read', productId],
    { revalidate: 30, tags: [`pricing-${productId}`] },
  )();
}

// Pre-release Phase 2 — build the same PlayerWithPricing rows as loadCached, but
// with EV from the synthesized `pre_release_base_ev` (there's no pricing_cache
// for an unreleased product). Feeds the same slot-pricing engine, so sentiment
// (breakerz_score) + compression apply. Only slot-eligible players with a
// baseline are included. See docs/plans/2026-08-14-pre-release-pricing.md.
async function loadPreReleaseBaselineRaw(productId: string): Promise<PlayerWithPricing[]> {
  const { data: playerProducts, error } = await supabaseAdmin
    .from('player_products')
    .select('*, player:players(*), buzz_score, breakerz_score, c_score')
    .eq('product_id', productId)
    .eq('insert_only', false)
    .order('id');
  if (error) throw error;
  if (!playerProducts?.length) return [];

  // Return the FULL roster (so PreReleaseLayout still shows every player). A
  // player with a baseline gets EV from it + source 'pre_release_baseline';
  // one without stays evMid=0 / 'none' (exactly like the old loadCached path
  // for pre-release). The board self-gates on "any baseline present".
  const rows: CachedPlayerRow[] = playerProducts.map(pp => {
    // Manual override wins over the synthesized baseline. Derives a low/high
    // band (0.35 / 2.5) so the pre-release board renders a sensible range.
    const override = evOverrideFor(pp);
    const hasBaseline = pp.pre_release_base_ev != null && Number(pp.pre_release_base_ev) > 0;
    const evMid = override?.evMid ?? (hasBaseline ? Number(pp.pre_release_base_ev) : 0);
    return {
      ...toPlayerProduct(pp),
      player: toPlayer(requiredEmbed(pp.player)),
      is_high_volatility: pp.player?.is_high_volatility ?? false,
      evLow: override?.evLow ?? evMid, evMid, evHigh: override?.evHigh ?? evMid,
      hobbyEVPerBox: evMid,
      hobbyWeight: 0, bdWeight: 0, hobbySlotCost: 0, bdSlotCost: 0,
      totalCost: 0, hobbyPerCase: 0, bdPerCase: 0, maxPay: 0,
      pricingSource: override ? ('override' as const) : hasBaseline ? ('pre_release_baseline' as const) : ('none' as const),
      confidence: null,
    };
  });
  return rows as PlayerWithPricing[];
}

export async function loadPreReleaseBaseline(productId: string): Promise<PlayerWithPricing[]> {
  return unstable_cache(
    () => loadPreReleaseBaselineRaw(productId),
    ['pre-release-baseline-read', productId],
    { revalidate: 30, tags: [`pricing-${productId}`] },
  )();
}
