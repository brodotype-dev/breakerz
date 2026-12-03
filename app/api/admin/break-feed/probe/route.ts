import { NextResponse } from 'next/server';
import { checkRole } from '@/lib/auth';
import { refreshGapProbes } from '@/lib/break-feed-probe';

export const dynamic = 'force-dynamic';
// ~40 gaps × 3 network calls at concurrency 4. Comfortably inside 300s today;
// the sweep's own concurrency limit is what keeps it there as the board grows.
export const maxDuration = 300;

/**
 * POST → re-probe every coverage gap against CardHedger + setchecklists.
 *
 * The nightly cron already does this, so the button exists for the case where
 * the admin believes something changed since — CardHedger added a set, a
 * checklist got published. It passes `force`, bypassing the staleness window:
 * a human clicking "Re-probe" and watching nothing happen is worse than the
 * handful of redundant calls.
 */
export async function POST() {
  const auth = await checkRole('admin', 'contributor');
  if (!auth) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  try {
    const summary = await refreshGapProbes(true);
    return NextResponse.json(summary);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Probe sweep failed';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
