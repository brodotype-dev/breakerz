import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { createClient } from '@/lib/supabase-server';
import { runBreakAnalysis, describeUnpriceableMix } from '@/lib/analysis';
import { getPriceableFormatsByProduct } from '@/lib/product-formats';
import { checkUsage, consumeUsage, type UsageResult } from '@/lib/usage';
import { captureServer } from '@/lib/posthog-server';
import { PH_EVENTS } from '@/lib/posthog-events';

export const maxDuration = 60;

interface AnalysisPayload {
  productId?: string;
  teams?: unknown;
  extraPlayerProductIds?: unknown;
  formats?: { hobby?: unknown; bd?: unknown; jumbo?: unknown };
  caseCosts?: { hobby?: unknown; bd?: unknown; jumbo?: unknown };
  askPrice?: unknown;
}

function toNonNegInt(v: unknown): number {
  const n = typeof v === 'number' ? v : parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function toPositiveNumber(v: unknown): number | undefined {
  if (v == null || v === '') return undefined;
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user && process.env.NODE_ENV !== 'development') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Check now so an over-limit user is refused before any work happens; the
  // charge lands further down, only once there is a verdict to charge for.
  let usage: UsageResult | null = null;
  if (user) {
    usage = await checkUsage(user.id);
    if (!usage.allowed) {
      return NextResponse.json({ error: 'Usage limit reached', upgrade: true, plan: usage.plan }, { status: 403 });
    }
  }

  try {
    const payload = (await req.json()) as AnalysisPayload & { team?: unknown; breakType?: unknown; numCases?: unknown };

    // Reject the legacy single-team shape with a clear error so older clients
    // know to update — easier to debug than a silent type mismatch.
    if (payload.team !== undefined || payload.breakType !== undefined) {
      return NextResponse.json(
        { error: 'Legacy payload shape detected. Send { teams: string[], formats: { hobby, bd, jumbo }, askPrice }.' },
        { status: 400 },
      );
    }

    const { productId, teams, extraPlayerProductIds, formats, caseCosts, askPrice } = payload;
    if (!productId || typeof productId !== 'string') {
      return NextResponse.json({ error: 'productId required' }, { status: 400 });
    }
    const teamList = Array.isArray(teams) ? teams.filter((t): t is string => typeof t === 'string') : [];
    const extraIds = Array.isArray(extraPlayerProductIds)
      ? extraPlayerProductIds.filter((t): t is string => typeof t === 'string')
      : [];
    if (!teamList.length && !extraIds.length) {
      return NextResponse.json({ error: 'Pick at least one team or player.' }, { status: 400 });
    }
    const ask = toPositiveNumber(askPrice);
    if (ask == null) {
      return NextResponse.json({ error: 'askPrice required' }, { status: 400 });
    }

    const cases = {
      hobby: toNonNegInt(formats?.hobby),
      bd: toNonNegInt(formats?.bd),
      jumbo: toNonNegInt(formats?.jumbo),
    };
    if (cases.hobby + cases.bd + cases.jumbo === 0) {
      return NextResponse.json({ error: 'Pick at least one case for any format.' }, { status: 400 });
    }

    const overrides = caseCosts ? {
      hobby: toPositiveNumber(caseCosts.hobby),
      bd: toPositiveNumber(caseCosts.bd),
      jumbo: toPositiveNumber(caseCosts.jumbo),
    } : undefined;

    const result = await runBreakAnalysis({
      productId,
      teams: teamList,
      extraPlayerProductIds: extraIds,
      formats: cases,
      caseCosts: overrides,
      askPrice: ask,
    });

    // A verdict is the product here, so refuse one built on a mix we could
    // only partly value — those cases leave fairValue while the ask still
    // covers them, which skews the signal toward PASS. The consumer surfaces
    // no longer offer such a format's counter; this closes the same hole for
    // direct callers. /api/my-breaks deliberately does NOT refuse: it records
    // a purchase that really happened and nulls the snapshot instead.
    if (result.unpriceable) {
      return NextResponse.json(
        { error: describeUnpriceableMix(result.unpriceable) },
        { status: 400 },
      );
    }

    // The verdict is real, so charge for it. Everything above this line —
    // the five payload rejections, the unpriceable-mix 400, and anything
    // runBreakAnalysis threw — now costs the caller nothing.
    if (usage) await consumeUsage(usage);

    // Slice 2b — fire the PostHog event when observation context was
    // actually applied (flag on AND ≥3 observations). Best-effort; never
    // fails the verdict response on analytics issues.
    if (user && result.observationContext.applied) {
      try {
        await captureServer({
          distinctId: user.id,
          event: PH_EVENTS.verdict_observation_context_applied,
          properties: {
            product_id: productId,
            observation_count: result.observationContext.observationCount,
            signal: result.signal,
          },
        });
      } catch {
        // ignore
      }
    }

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// GET — return active products with all format costs (for the analysis page dropdowns)
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user && process.env.NODE_ENV !== 'development') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data: products } = await supabaseAdmin
    .from('products')
    .select('id, name, year, sport:sports(name), hobby_case_cost, bd_case_cost, jumbo_case_cost, hobby_am_case_cost, bd_am_case_cost, jumbo_am_case_cost')
    .eq('is_active', true)
    .order('name');

  // Which formats each product can actually PRICE, not merely charge for.
  // /analysis holds no roster client-side, so it cannot run poolMembership the
  // way the break page does — the pool half of the test is answered here and
  // shipped with the product list. Without it the client would offer a counter
  // for any format with a case cost, which is how a jumbo mix reached
  // runBreakAnalysis and lost its cases out of the fair value entirely.
  const formatsByProduct = await getPriceableFormatsByProduct(products ?? []);
  const withFormats = (products ?? []).map(p => ({
    ...p,
    priceableFormats: formatsByProduct[p.id] ?? [],
  }));

  return NextResponse.json({ products: withFormats });
}
