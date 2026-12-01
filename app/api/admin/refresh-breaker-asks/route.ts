import { NextRequest, NextResponse } from 'next/server';
import { checkRole } from '@/lib/auth';
import { refreshBreakerAsks } from '@/lib/breaker-asks';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * POST → pull the breaker storefront's break board, record every per-slot ask,
 * and project the attributable ones into `market_observations`.
 *
 * Accepts either an admin/contributor session (the button on
 * /admin/market-delta) or `Authorization: Bearer ${CRON_SECRET}` so the
 * nightly cron and any script can drive the same path — same arrangement as
 * /api/admin/refresh-break-feed and /api/admin/match-cardhedger.
 *
 * Cheap: one Shopify collection call plus one `.js` call per live break
 * (5 requests at today's board size). No Firecrawl, no LLM, no CardHedger.
 */
export async function POST(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const isCron = !!cronSecret && req.headers.get('authorization') === `Bearer ${cronSecret}`;

  if (!isCron) {
    const auth = await checkRole('admin', 'contributor');
    if (!auth) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const summary = await refreshBreakerAsks();
    // Failures land inside the summary's `errors` array rather than throwing,
    // so a partial pull still reports what it managed to record.
    return NextResponse.json(summary);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Breaker asks refresh failed';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
