import { NextResponse } from 'next/server';
import { refreshBreakFeed } from '@/lib/break-feed';
import { notifyActionableGaps } from '@/lib/break-feed-notify';
import { recordCronRun, recordCronStart } from '@/lib/cron-log';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Nightly cron: refresh the break feed.
 *
 * Cheap — one Alexandria call per Steel City page (3 today) plus one Firecrawl
 * scrape per Fanatics Live shop. Runs at 09:00 UTC, after the pricing crons
 * have finished competing for the function budget.
 *
 * `recordCronStart` fires at entry so the admin Cron Status panel sees the run
 * even if we get killed before the summary lands (the catalog cron learned
 * this the hard way — see CLAUDE.md observability notes).
 */
export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization');
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const started = Date.now();
  await recordCronStart('/api/cron/refresh-break-feed', started);

  try {
    const summary = await refreshBreakFeed();

    // Then tell someone, if a gap just became onboardable. Deliberately after
    // the refresh and in its own try: a notification failure must never make a
    // successful feed pull look like a failed one, and the feed data is the
    // thing with downstream value.
    let notify: Awaited<ReturnType<typeof notifyActionableGaps>> | { error: string };
    try {
      notify = await notifyActionableGaps();
    } catch (err) {
      notify = { error: err instanceof Error ? err.message : 'gap notify failed' };
    }

    await recordCronRun({
      cronPath: '/api/cron/refresh-break-feed',
      startedAt: started,
      processed: summary.rowsSeen,
      ok: summary.rowsUpserted,
      errors: summary.errors.length,
      skipped: summary.nonSportsSkipped,
      details: { summary, notify },
    });

    return NextResponse.json({ ...summary, notify });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Break feed refresh failed';
    await recordCronRun({
      cronPath: '/api/cron/refresh-break-feed',
      startedAt: started,
      processed: 0,
      ok: 0,
      errors: 1,
      skipped: 0,
      details: { error: msg },
    });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
