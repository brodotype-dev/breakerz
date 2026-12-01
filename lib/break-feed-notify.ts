// Notify when a Break Feed coverage gap becomes ONBOARDABLE.
//
// The gap board answers "what is the market breaking that we can't price". It
// is admin-only and pull-based, so it only tells anyone anything when someone
// remembers to open it. This closes that loop: when a gap crosses from
// "interesting" to "nothing is blocking the build", it comes to us.
//
// Two design decisions worth keeping:
//
// 1. FIRES ON THE TRANSITION, NOT THE STATE. `break_feed_gap_notices` records
//    each phrase the first time it is seen as actionable. Without that the
//    cron mails the same gap every night, the recipient filters it, and the
//    alert becomes worse than nothing.
//
// 2. PROBES ONLY THE TOP FEW BY ASK DOLLARS. Deciding actionability costs a
//    CardHedger `findCanonicalSet` call plus a setchecklists HTTP probe PER
//    PHRASE. There are ~60 gap phrases on a typical board, so probing all of
//    them would add ~120 network calls to a cron that currently makes about
//    four. The top slice by ask dollars is the onboarding queue anyway — the
//    board ranks by it for exactly this reason — so the bound costs nothing
//    real. A gap that is not in today's top slice is simply evaluated on a
//    later night, when it has either grown or the board has shrunk.
import { supabaseAdmin } from './supabase';
import { productPhrase, phraseNamesProduct } from './break-feed-match';
import { prepareGap } from './break-feed-prepare';
import { sendActionableGapEmail } from './email';

/** How many gaps to probe per run. See decision 2 above. */
const PROBE_TOP_N = 10;

export interface GapNotifySummary {
  gapPhrases: number;
  probed: number;
  newlyActionable: number;
  emailed: number;
  recipients: number;
  /** Set when we found something to send but had nowhere to send it. */
  skippedReason?: string;
}

/**
 * Recipients come from `BREAK_FEED_NOTIFY_EMAILS` (comma-separated).
 *
 * Deliberately env-backed rather than hardcoded: these are personal addresses,
 * and personal addresses do not belong in a git history. Unset means the
 * feature is off, and the summary says so out loud rather than silently
 * succeeding — a notification that quietly sends to nobody is the same bug as
 * one that quietly sends nightly.
 */
function recipients(): string[] {
  return (process.env.BREAK_FEED_NOTIFY_EMAILS ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

export async function notifyActionableGaps(): Promise<GapNotifySummary> {
  // 1. The current gap board: unmatched sports breaks, grouped by phrase.
  const { data: rows, error } = await supabaseAdmin
    .from('upcoming_breaks')
    .select('title, sport, price, spots_available, matched_product_id')
    .is('matched_product_id', null);
  if (error) throw new Error(`gap read failed: ${error.message}`);

  const groups = new Map<
    string,
    { phrase: string; sport: string | null; askDollars: number; breakCount: number }
  >();
  for (const r of rows ?? []) {
    if (r.sport === 'non_sports') continue;
    const phrase = productPhrase(r.title as string);
    if (!phrase) continue;
    // Recurring show brands ("EW NFL MONDAY") are timeslots, not products.
    if (!phraseNamesProduct(phrase)) continue;

    // `spots_available` is what is LEFT, so this measures unsold market — the
    // right quantity for "what are we failing to price right now". Matches the
    // admin board's ranking so the email and the board agree.
    const price = typeof r.price === 'number' ? r.price : 0;
    const spots = typeof r.spots_available === 'number' ? r.spots_available : 0;
    const g = groups.get(phrase);
    if (g) {
      g.askDollars += price * spots;
      g.breakCount += 1;
      g.sport = g.sport ?? (r.sport as string | null);
    } else {
      groups.set(phrase, {
        phrase,
        sport: (r.sport as string | null) ?? null,
        askDollars: price * spots,
        breakCount: 1,
      });
    }
  }

  const ranked = [...groups.values()].sort(
    (a, b) => b.askDollars - a.askDollars || b.breakCount - a.breakCount,
  );

  // 2. Skip phrases already recorded — those were notified (or at least seen
  //    as actionable) on an earlier night.
  const { data: known } = await supabaseAdmin
    .from('break_feed_gap_notices')
    .select('phrase');
  const seen = new Set((known ?? []).map(k => k.phrase as string));
  const candidates = ranked.filter(g => !seen.has(g.phrase)).slice(0, PROBE_TOP_N);

  const summary: GapNotifySummary = {
    gapPhrases: ranked.length,
    probed: candidates.length,
    newlyActionable: 0,
    emailed: 0,
    recipients: recipients().length,
  };
  if (candidates.length === 0) return summary;

  // 3. Resolve sport ids once rather than per candidate.
  const { data: sportRows } = await supabaseAdmin.from('sports').select('id, slug');
  const sportIdBySlug = new Map((sportRows ?? []).map(s => [s.slug as string, s.id as string]));

  // 4. Probe. Sequential on purpose: this hits CardHedger and a third-party
  //    site, and a nightly cron has no reason to burst them.
  const actionable: Array<{
    phrase: string;
    sport: string | null;
    askDollars: number;
    breakCount: number;
    chSetName: string | null;
    checklistCards: number | null;
  }> = [];

  for (const c of candidates) {
    const slug = c.sport && c.sport !== 'non_sports' ? c.sport : null;
    const sportId = slug ? (sportIdBySlug.get(slug) ?? null) : null;
    let prepared;
    try {
      prepared = await prepareGap(c.phrase, slug, sportId);
    } catch {
      // One unreachable probe must not abort the run or, worse, record the
      // phrase as handled. Leave it unrecorded so a later night retries it.
      continue;
    }
    if (!prepared.actionable) continue;

    actionable.push({
      phrase: c.phrase,
      sport: c.sport,
      askDollars: c.askDollars,
      breakCount: c.breakCount,
      chSetName: prepared.draft.ch_set_name,
      checklistCards: prepared.checklist.cards,
    });
  }

  summary.newlyActionable = actionable.length;
  if (actionable.length === 0) return summary;

  const to = recipients();
  if (to.length === 0) {
    // Record nothing. If we marked these as handled now, the first night after
    // someone sets the env var would report "nothing new" forever.
    summary.skippedReason =
      'BREAK_FEED_NOTIFY_EMAILS is unset — nothing recorded, so these will send once it is configured';
    return summary;
  }

  // 5. Send first, record second. Recording a phrase we failed to send is the
  //    unrecoverable direction: the gap is then permanently silent.
  await sendActionableGapEmail({ to, gaps: actionable });
  summary.emailed = actionable.length;

  const now = new Date().toISOString();
  const { error: insErr } = await supabaseAdmin.from('break_feed_gap_notices').upsert(
    actionable.map(a => ({
      phrase: a.phrase,
      sport: a.sport,
      ask_dollars: a.askDollars,
      break_count: a.breakCount,
      ch_set_name: a.chSetName,
      checklist_cards: a.checklistCards,
      became_actionable_at: now,
      notified_at: now,
    })),
    { onConflict: 'phrase', ignoreDuplicates: true },
  );
  if (insErr) {
    // The mail already went out, so this is a duplicate-next-night risk rather
    // than a silent miss. Surface it instead of throwing over a sent email.
    summary.skippedReason = `notice rows not recorded (${insErr.message}) — this gap may re-notify`;
  }

  return summary;
}
