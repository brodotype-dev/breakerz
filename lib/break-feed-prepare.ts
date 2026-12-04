// Turn a Break Feed coverage gap into a ready-to-paste product draft.
//
// The gap list answers "what is the market breaking that we can't price". This
// answers the immediate next question — "so what would it take to add it" —
// by deriving everything that IS derivable and being explicit about what isn't.
//
// Deliberately NOT a one-click create. `createProduct` publishes to the
// consumer Research grid immediately, and a product with no checklist, no CH
// match and no pricing would render empty there. The draft is reviewed by a
// human, and the one-click path creates it INACTIVE.
//
// The highest-value field here is `ch_set_name`. CardHedger's set naming does
// not match hobby naming ("2026 Topps Chrome Football" vs whatever CH calls
// it), getting it wrong means matching silently finds nothing, and
// findCanonicalSet already solves it — it was just never wired to this.

import { findCanonicalSet } from './cardhedger-catalog';
import { getSetCardCount } from './cardhedger';
import { PRODUCT_LINES } from './product-lines';

/**
 * Shape accepted by createProduct() in app/admin/products/actions.ts, with one
 * DELIBERATE divergence: `sport_id` is nullable here and required there.
 *
 * That is not an oversight to paper over by loosening createProduct. A gap
 * phrase scraped from a break title may not name a sport we carry, and the
 * honest representation of "we could not infer it" is null plus an entry in
 * `missing[]` — not a guessed sport that silently files the product under the
 * wrong one. The create path must gate on `actionable`, which already requires
 * a non-null sport id, and narrow the type there.
 */
export interface ProductDraft {
  name: string;
  year: string;
  sport_id: string | null;
  manufacturer: string;
  product_line: string | null;
  hobby_case_cost: number | null;
  bd_case_cost: number | null;
  jumbo_case_cost: number | null;
  hobby_autos_per_case: number | null;
  bd_autos_per_case: number | null;
  release_date: string | null;
  ch_set_name: string | null;
  lifecycle_status: 'pre_release' | 'live' | 'dormant';
  is_active: boolean;
}

export interface ChecklistSource {
  available: boolean;
  cards: number | null;
  checklistUrl: string;
  oddsUrl: string;
}

export interface PreparedGap {
  phrase: string;
  draft: ProductDraft;
  /** CH candidates, best first. Empty = CardHedger has no such set. */
  chCandidates: Array<{ set_name: string; year?: string; category?: string }>;
  checklist: ChecklistSource;
  /** Fields a human must still supply. Never guessed. */
  missing: string[];
  /** True when CH has the set AND a checklist exists — i.e. onboardable now. */
  actionable: boolean;
}

const SETCHECKLISTS_BASE = 'https://setchecklists.com';

/** CH's `category` values, keyed by our sport slug. */
const CH_CATEGORY: Record<string, string> = {
  baseball: 'Baseball',
  basketball: 'Basketball',
  football: 'Football',
  hockey: 'Hockey',
  soccer: 'Soccer',
};

/**
 * "2025-26 Topps Stadium Club Basketball" → "2025-26-topps-stadium-club-basketball".
 * Matches setchecklists' own slug scheme — verified against four live products.
 */
export function setchecklistsSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Leading season token: "2026" or "2025-26". */
export function yearFromName(name: string): string {
  const m = name.match(/\b(20\d{2}(?:-\d{2})?)\b/);
  return m ? m[1] : '';
}

/**
 * Longest matching product-line label wins, so "Topps Chrome Sapphire" beats
 * "Topps Chrome". Returns the line key plus its manufacturer.
 */
export function inferLine(name: string): { product_line: string | null; manufacturer: string } {
  const haystack = name.toLowerCase();
  let best: { key: string; manufacturer: string; len: number } | null = null;
  for (const line of PRODUCT_LINES) {
    const label = line.label.toLowerCase();
    if (!label || !haystack.includes(label)) continue;
    if (!best || label.length > best.len) {
      best = { key: line.key, manufacturer: line.manufacturer, len: label.length };
    }
  }
  if (best) return { product_line: best.key, manufacturer: best.manufacturer };

  // No line matched — fall back to a bare manufacturer read so the draft still
  // carries something useful rather than an empty required field.
  if (/\bbowman\b|\btopps\b/.test(haystack)) return { product_line: null, manufacturer: 'Topps' };
  if (/\bpanini\b|\bdonruss\b|\bprizm\b|\bselect\b/.test(haystack)) return { product_line: null, manufacturer: 'Panini' };
  if (/\bupper deck\b|\bo-pee-chee\b|\bopc\b/.test(haystack)) return { product_line: null, manufacturer: 'Upper Deck' };
  return { product_line: null, manufacturer: 'Other' };
}

/**
 * HEAD the checklist CSV, and count its rows when present.
 *
 * Fails soft by design: setchecklists is an unaffiliated third party with no
 * stability guarantee (see docs/break-feed.md), so a 404 or a changed URL
 * shape must degrade this panel, never break the page.
 */
export async function probeChecklist(productName: string): Promise<ChecklistSource> {
  const slug = setchecklistsSlug(productName);
  const checklistUrl = `${SETCHECKLISTS_BASE}/${slug}/${slug}-checklist.csv`;
  const oddsUrl = `${SETCHECKLISTS_BASE}/${slug}/${slug}-odds.csv`;
  try {
    const res = await fetch(checklistUrl, { signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return { available: false, cards: null, checklistUrl, oddsUrl };
    const text = await res.text();
    // Minus the header row.
    const cards = Math.max(0, text.trim().split('\n').length - 1);
    return { available: true, cards, checklistUrl, oddsUrl };
  } catch {
    return { available: false, cards: null, checklistUrl, oddsUrl };
  }
}

/**
 * What CardHedger and setchecklists actually have for one gap phrase.
 *
 * Split out of `prepareGap` so the nightly probe cron and the on-click Prepare
 * panel run the SAME check. Two implementations would drift, and the column
 * Brody reads at a glance has to mean what the panel means.
 */
export interface GapProbe {
  chCandidates: Array<{ set_name: string; year?: string; category?: string }>;
  /** Best candidate's name, or null when CH knows no such set. */
  chSetName: string | null;
  /**
   * How many cards CH actually holds for `chSetName`, or null when we have no
   * candidate to count (or the count call failed).
   *
   * This — not set existence — is the signal. Four sets we looked for exist in
   * CH as a row with 0 or 1 cards behind them (Gilded, Panini Absolute FB,
   * Stadium Club BB, Five Star BB). A set-exists checkmark would read green on
   * exactly the products that cannot be priced, which is backwards.
   */
  chCardCount: number | null;
  checklist: ChecklistSource;
  /** Network failure, not absence. An empty CH result is data; this is not. */
  error: string | null;
}

/** True when CH has enough behind the set name to be worth matching against. */
export function chIsUsable(p: Pick<GapProbe, 'chSetName' | 'chCardCount'>): boolean {
  return !!p.chSetName && (p.chCardCount ?? 0) > 1;
}

export async function probeGap(phrase: string, sportSlug: string | null): Promise<GapProbe> {
  let error: string | null = null;

  const [chCandidates, checklist] = await Promise.all([
    findCanonicalSet(phrase, sportSlug ? CH_CATEGORY[sportSlug] : undefined)
      .then(r => r.slice(0, 5))
      .catch(err => {
        error = err instanceof Error ? err.message : 'CardHedger set search failed';
        return [] as GapProbe['chCandidates'];
      }),
    probeChecklist(phrase),
  ]);

  const chSetName = chCandidates[0]?.set_name ?? null;

  // getSetCardCount, not getCardsBySet: CH caps a pure-filter count at 10,000,
  // which would render "10,000 cards" for every gap whose set is bigger than
  // that and make a 51,132-card set look like a 10,000-card one. It does not
  // change the usable/unusable verdict below (chIsUsable only asks for > 1),
  // but the number on screen has to be the real one.
  //
  // 30s with one retry, not 15s single-shot. Measured 2026-12-02: the count
  // for "2026 Topps Gilded Collection Baseball" took 8.4s cold and 2.2s warm,
  // and a 15s ceiling had already produced a spurious timeout on it. CH's
  // first call for a set it hasn't served recently is slow enough that a tight
  // budget turns a healthy set into a scary-looking cell.
  let chCardCount: number | null = null;
  if (chSetName) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await getSetCardCount(chSetName, { timeoutMs: 30_000 });
        chCardCount = res.count;
        error = null;
        break;
      } catch (err) {
        // Leave null rather than 0: "we couldn't count" is not "there are
        // none". Writing 0 here would render "Set exists · 0 cards — nothing
        // to price against yet" for Gilded, which actually holds 3,510 —
        // sending Brody to request a set CardHedger already has.
        error = err instanceof Error ? err.message : 'CardHedger card count failed';
      }
    }
  }

  return { chCandidates, chSetName, chCardCount, checklist, error };
}

/**
 * Build the draft for one coverage-gap phrase.
 *
 * `sportId` is resolved by the caller from the feed row's sport, because the
 * feed's sport string and our `sports` table are different vocabularies.
 */
export async function prepareGap(
  phrase: string,
  sportSlug: string | null,
  sportId: string | null,
): Promise<PreparedGap> {
  const { product_line, manufacturer } = inferLine(phrase);
  const year = yearFromName(phrase);

  const { chCandidates, checklist } = await probeGap(phrase, sportSlug);

  const draft: ProductDraft = {
    name: phrase,
    year,
    sport_id: sportId,
    manufacturer,
    product_line,
    // Case costs are NOT derivable from any source we have. WaxStat can fill
    // them later per product; guessing here would put a fabricated number
    // straight into slot pricing, since breakCost drives every slot.
    hobby_case_cost: null,
    bd_case_cost: null,
    jumbo_case_cost: null,
    hobby_autos_per_case: null,
    bd_autos_per_case: null,
    release_date: null,
    ch_set_name: chCandidates[0]?.set_name ?? null,
    lifecycle_status: 'pre_release',
    // Inactive on purpose — see the file header.
    is_active: false,
  };

  const missing: string[] = [];
  if (!sportId) missing.push('sport');
  if (!year) missing.push('year');
  if (!draft.ch_set_name) missing.push('ch_set_name (CardHedger has no matching set)');
  if (!checklist.available) missing.push('checklist (no CSV at setchecklists)');
  missing.push('case costs');

  return {
    phrase,
    draft,
    chCandidates,
    checklist,
    missing,
    actionable: !!draft.ch_set_name && checklist.available && !!sportId,
  };
}
