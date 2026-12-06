import { supabaseAdmin } from '@/lib/supabase';
import { priceableFormats } from '@/lib/engine';
import type { BreakFormat } from '@/lib/types';

/** The case-cost columns every caller here already has in hand. */
export interface ProductCaseCosts {
  id: string;
  hobby_case_cost?: number | null;
  bd_case_cost?: number | null;
  jumbo_case_cost?: number | null;
  hobby_am_case_cost?: number | null;
  bd_am_case_cost?: number | null;
  jumbo_am_case_cost?: number | null;
}

/**
 * Which formats each product can actually PRICE, not merely charge for.
 *
 * The server-side half of `priceableFormats` (lib/engine.ts): a format needs a
 * case cost AND a pool that can take an allocation. Surfaces holding a priced
 * roster — the break page — answer the pool half from `poolMembership` and do
 * not need this; the ones that hold only a product list do.
 *
 * `player_products` carries `hobby_sets` and `bd_only_sets` but NO
 * `jumbo_sets` column (42703), so jumbo's engine gate is structurally false
 * and its pool can never have a member. BD is ungated in the engine, so any
 * eligible player counts.
 */
export async function getPriceableFormatsByProduct(
  products: ProductCaseCosts[],
): Promise<Record<string, BreakFormat[]>> {
  const pool = new Map<string, { hobby: number; bd: number; jumbo: number }>();
  for (const p of products) pool.set(p.id, { hobby: 0, bd: 0, jumbo: 0 });

  const ids = [...pool.keys()];
  // 200-UUID chunks: Kong rejects a query string past ~8KB (gotcha #11).
  for (let i = 0; i < ids.length; i += 200) {
    const { data: rows } = await supabaseAdmin
      .from('player_products')
      .select('product_id, hobby_sets')
      .in('product_id', ids.slice(i, i + 200))
      .eq('insert_only', false);
    for (const r of rows ?? []) {
      if (!r.product_id) continue;
      const entry = pool.get(r.product_id);
      if (!entry) continue;
      entry.bd += 1;
      if ((r.hobby_sets ?? 0) > 0) entry.hobby += 1;
    }
  }

  const out: Record<string, BreakFormat[]> = {};
  for (const p of products) {
    const members = pool.get(p.id) ?? { hobby: 0, bd: 0, jumbo: 0 };
    const cost: Record<BreakFormat, number | null> = {
      hobby: p.hobby_am_case_cost ?? p.hobby_case_cost ?? null,
      bd: p.bd_am_case_cost ?? p.bd_case_cost ?? null,
      jumbo: p.jumbo_am_case_cost ?? p.jumbo_case_cost ?? null,
    };
    out[p.id] = priceableFormats({
      hasCaseCost: f => cost[f] != null,
      poolHasMembers: f => members[f] > 0,
    });
  }
  return out;
}
