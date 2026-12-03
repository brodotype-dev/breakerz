import { NextRequest, NextResponse } from 'next/server';
import { checkRole } from '@/lib/auth';
import { runInsightReplay } from '@/lib/evals/insight-replay';
import type { ClaudeEffort } from '@/lib/insights-parser';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const EFFORTS = ['low', 'medium', 'high', 'max'] as const;

/**
 * POST → run the insight-replay eval suite and persist the result.
 *
 * Accepts an admin/contributor session (the button on /admin/evals) or
 * `Authorization: Bearer ${CRON_SECRET}`, matching every other admin route
 * so a script can drive the same path.
 *
 * Body (all optional):
 *   limit   number  cap the cases — every case is a real API call
 *   model   string  model under test, defaults to MODELS.matcher
 *   effort  string  low | medium | high | max, defaults to EFFORT.matcher
 *   includeDiscarded boolean
 *   notes   string  why this run exists ("baseline before prompt edit")
 *
 * Runs serially inside the 300s cap, which bounds how many cases one request
 * can cover. `limit` exists for that reason as much as for cost: the full
 * 42-case set against a ~2,900-player roster prompt will not finish in one
 * invocation, and a partially-written run is worse than a smaller honest one.
 */
export async function POST(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const isCron = !!cronSecret && req.headers.get('authorization') === `Bearer ${cronSecret}`;

  if (!isCron) {
    const auth = await checkRole('admin', 'contributor');
    if (!auth) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));

  const rawEffort = typeof body?.effort === 'string' ? body.effort : undefined;
  if (rawEffort && !EFFORTS.includes(rawEffort as (typeof EFFORTS)[number])) {
    return NextResponse.json(
      { error: `effort must be one of ${EFFORTS.join(', ')}` },
      { status: 400 },
    );
  }

  const limit = typeof body?.limit === 'number' && body.limit > 0 ? Math.floor(body.limit) : undefined;

  try {
    const summary = await runInsightReplay({
      limit,
      model: typeof body?.model === 'string' ? body.model : undefined,
      effort: rawEffort as ClaudeEffort | undefined,
      includeDiscarded: body?.includeDiscarded !== false,
      notes: typeof body?.notes === 'string' ? body.notes : undefined,
    });

    // Cases are already persisted; don't ship them back in the response.
    const { cases, ...rest } = summary;
    return NextResponse.json({ ...rest, caseCount: cases.length });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Eval run failed';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
