import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { recordCronRun } from '@/lib/cron-log';
import { alertRecipients, sendInvariantAlertEmail, sendInvariantCheckFailedEmail } from '@/lib/email';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Nightly: assert the data invariants and alert if any went over budget.
 *
 * This is the piece that makes the harness worth having. Before it, eight
 * invariants existed and nothing ran them — the only caller was a line in
 * docs/data-semantics.md telling a human to type a command. A check that runs
 * when someone remembers is a check for the failure modes someone remembers,
 * and every defect it covers was found by accident.
 *
 * Concretely: the 2026-12-01 run of this would have reported 201 inverted EV
 * legs at 07:15 UTC, four hours after the cron created them. They were instead
 * found by hand that afternoon.
 *
 * Scheduled at 07:15 UTC — after the pricing fan-out finishes (it runs every 30
 * minutes from 03:00 to 06:30) so this measures settled data, and clear of the
 * 07:00 dormant-pricing slot on the 1st and 15th.
 *
 * Only OVER-BUDGET invariants are emailed. One sitting at its budget is known
 * debt, and mailing known debt nightly trains the recipient to filter the whole
 * channel — the same reasoning as the break-feed gap notice.
 */
interface InvariantRow {
  invariant: string;
  violations: number;
  budget: number;
  note: string | null;
}

export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization');
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const started = Date.now();

  try {
    const { data, error } = await supabaseAdmin.rpc('check_data_invariants');
    if (error) throw new Error(`check_data_invariants failed: ${error.message}`);

    const rows = ((data ?? []) as InvariantRow[]).map(r => ({
      ...r,
      violations: Number(r.violations),
      budget: Number(r.budget),
    }));
    const failing = rows.filter(r => r.violations > r.budget);
    const debt = rows.filter(r => r.violations > 0 && r.violations <= r.budget);

    const to = alertRecipients();
    let emailed = false;
    let skippedReason: string | undefined;

    if (failing.length === 0) {
      // Nothing to say. Deliberately silent on a clean run: a nightly "all
      // good" email is the fastest way to make the alerting worthless.
    } else if (to.length === 0) {
      skippedReason =
        'ALERT_NOTIFY_EMAILS / BREAK_FEED_NOTIFY_EMAILS unset — invariants are over budget and nobody was told';
    } else {
      await sendInvariantAlertEmail({
        to,
        failing,
        checkedAt: new Date(started).toISOString(),
      });
      emailed = true;
    }

    const summary = {
      invariants: rows.length,
      failing: failing.length,
      failingNames: failing.map(f => f.invariant),
      debt: debt.length,
      emailed,
      recipients: to.length,
      ...(skippedReason ? { skippedReason } : {}),
      rows,
    };

    await recordCronRun({
      cronPath: '/api/cron/verify-invariants',
      startedAt: started,
      processed: rows.length,
      // `ok` counts invariants within budget, `errors` those over it, so the
      // admin Cron Status panel shows a failing invariant as a failing run
      // rather than a successful one that happened to find problems.
      ok: rows.length - failing.length,
      errors: failing.length,
      skipped: 0,
      details: { summary },
    });

    return NextResponse.json(summary);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invariant check failed';

    // A check that could not run is louder news than one that found something:
    // it timed out every night from 2026-12-03 to 2026-12-22 and only the cron
    // log knew. A mail failure must not cost us the log row, so it is caught.
    const to = alertRecipients();
    let emailed = false;
    let emailError: string | undefined;
    try {
      await sendInvariantCheckFailedEmail({ to, error: msg, checkedAt: new Date(started).toISOString() });
      emailed = to.length > 0;
    } catch (e) {
      emailError = e instanceof Error ? e.message : String(e);
    }

    await recordCronRun({
      cronPath: '/api/cron/verify-invariants',
      startedAt: started,
      processed: 0,
      ok: 0,
      errors: 1,
      skipped: 0,
      details: { error: msg, emailed, recipients: to.length, ...(emailError ? { emailError } : {}) },
    });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
