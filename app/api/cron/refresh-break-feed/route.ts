import { NextResponse } from 'next/server';
import { refreshBreakFeed } from '@/lib/break-feed';
import { refreshBreakerAsks } from '@/lib/breaker-asks';
import { notifyActionableGaps } from '@/lib/break-feed-notify';
import { refreshGapProbes } from '@/lib/break-feed-probe';
import { refreshToppsLaunchDocs } from '@/lib/topps-launches';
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

    // Breaker storefront asks — per-team / per-player prices from a shop's own
    // Shopify catalog, projected into market_observations for Market Delta.
    //
    // Daily rather than weekly on purpose. The board turns over faster than a
    // week (break numbers moved 1055 → 1058 inside a few days), so a weekly
    // pull would silently miss most of what the market offered, and the cost
    // of a daily pull is ~5 HTTP requests against a public JSON endpoint.
    // Reporting can be weekly; collection should not be.
    //
    // Own try/catch: this is a different vendor on a different protocol from
    // the feed sources above, and a Shopify hiccup must not make a healthy
    // feed pull look like a failed cron.
    let breakerAsks: Awaited<ReturnType<typeof refreshBreakerAsks>> | { error: string };
    try {
      breakerAsks = await refreshBreakerAsks();
    } catch (err) {
      breakerAsks = { error: err instanceof Error ? err.message : 'breaker asks failed' };
    }

    // Probe every coverage gap against CardHedger + setchecklists, so the
    // board can say "this can't be onboarded yet" BEFORE an admin clicks
    // Prepare and spends a 60s round trip finding out. Must run after the
    // refresh — the gap list is derived from the rows it just wrote.
    //
    // Own try/catch: a CardHedger outage must not make a healthy feed pull
    // look like a failed cron. A stale probe column degrades; it never blocks.
    let gapProbes: Awaited<ReturnType<typeof refreshGapProbes>> | { error: string };
    try {
      gapProbes = await refreshGapProbes();
    } catch (err) {
      gapProbes = { error: err instanceof Error ? err.message : 'gap probe failed' };
    }

    // Topps' own odds + checklist PDFs, off launches.topps.com. One ~2MB GET
    // of a Gatsby page-data JSON -- no Firecrawl, no LLM, no key. Feeds both
    // the onboarding queue (odds/checklists for gaps) and the staleness flag
    // (Topps republished a checklist for a product we already carry).
    //
    // Own try/catch, same reasoning as the probe leg above.
    let toppsDocs: Awaited<ReturnType<typeof refreshToppsLaunchDocs>> | { error: string };
    try {
      toppsDocs = await refreshToppsLaunchDocs();
    } catch (err) {
      toppsDocs = { error: err instanceof Error ? err.message : 'topps launch ingest failed' };
    }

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
      details: { summary, notify, breakerAsks, gapProbes, toppsDocs },
    });

    return NextResponse.json({ ...summary, notify, breakerAsks, gapProbes, toppsDocs });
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
