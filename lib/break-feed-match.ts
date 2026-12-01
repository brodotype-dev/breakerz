// Break-title → product matching for the admin break feed.
//
// Source titles are breaker-written marketing copy, not catalog names:
//
//   "2026 Topps Chrome Football Jumbo Hobby 4-Box (HALF CASE) PYT Group Break #3 - Steve"
//   "2025-26 Topps Cosmic Chrome Basketball Hobby Box Random Division Group Break #44"
//   "GILDED BASEBALL RELEASE DAY w/ EAST WEST!"
//
// We want to know which of OUR active products a title refers to, and — just
// as important — when it refers to a product we do not carry. An unmatched
// row is the signal: it means the market is breaking something we cannot
// price. So a false positive is worse than a miss here. A miss shows up as a
// coverage gap to review; a false positive silently tells us we have coverage
// we don't have.
//
// The rule is deliberately strict and deliberately NOT an LLM call:
//
//   1. Every core token of the product name must appear in the title.
//   2. No "intruder" token may sit inside the span those tokens occupy.
//
// Rule 2 is what stops "2026 Topps Chrome Baseball" from claiming
// "2026 Topps COSMIC Chrome Baseball" — a one-word difference that is a
// completely different product at a completely different price point. The
// intruder check generalises, so it also rejects Stadium Club, Five Star,
// Museum, Inception, Gilded and every other line we have never onboarded,
// without us maintaining a vocabulary of them.
//
// Known naming divergences between our catalog and retail copy live in
// TITLE_ALIASES, as explicit, greppable exceptions.

export interface MatchableProduct {
  id: string;
  name: string;
  slug: string;
}

export type MatchConfidence = 'exact' | 'alias' | 'none';

export interface BreakMatch {
  productId: string | null;
  productName: string | null;
  confidence: MatchConfidence;
  /** Human-readable why, rendered in the admin table for unmatched rows. */
  reason: string;
}

/**
 * Words that mark the end of the product name and the start of break
 * configuration copy. Shared by `productPhrase` (where they bound the phrase)
 * and `POST_NAME_CONFIG` (where they are what may legally follow a match).
 */
const CONFIG_BOUNDARY_WORDS = [
  'hobby', 'jumbo', 'box', 'boxes', 'case', 'cases', 'half', 'pyt', 'pyts',
  'random', 'mixer', 'mixers', 'group', 'break', 'breaks', 'breaking',
  'blaster', 'cello', 'tin', 'tins', 'pack', 'packs', 'fotl', 'retail',
  'mega', 'live', 'presale', 'w', 'with', 'release', 'day', 'two', 'one',
];

/**
 * Tokens that may sit inside a matched span without disqualifying it.
 * Keep this list tiny — every addition is a chance for a false positive.
 */
const SPAN_FILLER = new Set(['edition', 'the', 'and', 'card', 'cards', 'collection']);

/**
 * Words dropped from a product name before matching. These carry no
 * discriminating power: every product is "cards" from some "box".
 */
const NAME_NOISE = new Set(['edition', 'the', 'and', 'cards', 'card']);

/**
 * Explicit aliases for products whose retail name differs from ours.
 * Keyed by product slug; each entry is a set of core tokens to try in
 * addition to the ones derived from `products.name`.
 *
 * `2026 Bowman Sapphire Baseball` is our name for what Topps and every
 * retailer calls "Bowman Chrome Baseball Sapphire Edition" — the extra
 * "chrome" would otherwise trip the intruder check.
 */
const TITLE_ALIASES: Record<string, string[][]> = {
  '2026-bowman-sapphire-baseball': [['bowman', 'chrome', 'baseball', 'sapphire']],
  '2026-bowman-basketball-sapphire': [['bowman', 'chrome', 'basketball', 'sapphire']],
  'o-pee-chee-platinum-hockey': [
    ['o', 'pee', 'chee', 'platinum', 'hockey'],
    ['opc', 'platinum', 'hockey'],
  ],
};

/** Lowercase, strip trademark marks, collapse punctuation to spaces. */
export function normalizeTitle(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[®™©]/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * A season token is a 4-digit year, optionally with a 2-digit continuation
 * ("2025 26" after normalization). Returns the canonical form "2025-26" or
 * "2026" so a product's season can be compared to a title's.
 */
export function extractSeasons(normalized: string): string[] {
  const out: string[] = [];
  const re = /\b(20\d{2})(?:\s+(\d{2}))\b|\b(20\d{2})\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(normalized)) !== null) {
    if (m[1] && m[2]) {
      // "2025 26" — only a season if the second half follows the first.
      const start = Number(m[1]);
      const end = Number(m[2]);
      if ((start + 1) % 100 === end) {
        out.push(`${m[1]}-${m[2]}`);
        continue;
      }
      out.push(m[1]);
      continue;
    }
    if (m[3]) out.push(m[3]);
  }
  return [...new Set(out)];
}

function isSeasonToken(token: string, next: string | undefined): boolean {
  if (/^20\d{2}$/.test(token)) return true;
  // the trailing half of "2025 26"
  if (/^\d{2}$/.test(token)) return true;
  void next;
  return false;
}

/**
 * The discriminating words of a product name: everything that is not a
 * season and not noise. "2025-26 Topps Cosmic Chrome® Basketball" →
 * [topps, cosmic, chrome, basketball].
 */
export function coreTokens(productName: string): string[] {
  const tokens = normalizeTitle(productName).split(' ').filter(Boolean);
  return tokens.filter((t, i) => !isSeasonToken(t, tokens[i + 1]) && !NAME_NOISE.has(t));
}

interface SpanCheck {
  ok: boolean;
  intruder?: string;
  missing?: string;
  /** A product-line qualifier sitting immediately after the matched span. */
  qualifier?: string;
}

/**
 * Words that may follow a product name without changing which product it is:
 * break configuration, pack format and sales copy.
 *
 * This exists because the intruder check below only guards the span BETWEEN
 * the first and last core token. A qualifier that TRAILS the span was
 * invisible to it, so `2026 Topps Chrome Baseball Logofractor Edition` matched
 * base `2026 Topps Chrome Baseball` — 14 boards' worth on one shop — while
 * `2025 Topps Chrome Black Football` was correctly rejected only because
 * "black" happened to land inside the span. Same class of error, opposite
 * outcome, decided by word order.
 *
 * Phrased as an allowlist of configuration words rather than a denylist of
 * sub-lines, for the same reason as the intruder check: we cannot enumerate
 * every line Topps will ship, but we can enumerate how a break is described.
 * An unknown word after the product name means an unknown product.
 */
const POST_NAME_CONFIG = new Set([
  ...CONFIG_BOUNDARY_WORDS,
  // Formats the boundary list did not need but this check does.
  'delight', 'breakers', 'breaker', 'sealed',
  // Case/box quantities.
  'full', 'single', 'singles', 'double', 'triple', 'quad', 'dual',
  // Break style copy.
  'pick', 'your', 'team', 'teams', 'player', 'players', 'spot', 'spots',
  'choose', 'draft', 'drafted', 'division', 'divisions', 'serial',
  'personal', 'rip', 'rips', 'pyp', 'pyps',
]);

/**
 * Does `core` appear in `titleTokens` with nothing foreign wedged inside the
 * span it occupies? Order-insensitive (retail copy reorders freely —
 * "Baseball Sapphire Edition" vs "Sapphire Baseball"), but gap-sensitive.
 */
/**
 * Every minimal window of `titleTokens` that contains at least one occurrence
 * of each core token, shortest first.
 *
 * Why not just `indexOf` each token and take min/max: `indexOf` returns the
 * FIRST occurrence, and a token can legitimately appear twice. Break
 * storefronts prefix their titles with the sport —
 *
 *   "Baseball Break 1056 - 2026 Bowman Chrome Baseball Hobby 12 Box ..."
 *
 * — so for core [bowman, chrome, baseball] the first "baseball" is index 0,
 * the span becomes 0..5, and "break" plus the listing number land inside it
 * as intruders. Every title from that shop failed on this, which made the
 * whole source permanently unmatchable no matter what we onboarded.
 *
 * Standard minimum-window sweep. Titles are a couple of dozen tokens and
 * cores are a handful, so the cost is irrelevant.
 */
function minimalWindows(titleTokens: string[], core: string[]): Array<[number, number]> {
  const need = new Set(core);
  const hits: number[] = [];
  for (let i = 0; i < titleTokens.length; i++) {
    if (need.has(titleTokens[i])) hits.push(i);
  }

  const windows: Array<[number, number]> = [];
  const have = new Map<string, number>();
  let left = 0;
  for (let right = 0; right < hits.length; right++) {
    const tok = titleTokens[hits[right]];
    have.set(tok, (have.get(tok) ?? 0) + 1);

    while (have.size === need.size) {
      windows.push([hits[left], hits[right]]);
      const leftTok = titleTokens[hits[left]];
      const n = (have.get(leftTok) ?? 0) - 1;
      if (n === 0) have.delete(leftTok);
      else have.set(leftTok, n);
      left++;
    }
  }

  // Shortest first: the tightest window is the one most likely to be the
  // product name rather than an accidental spread across the whole title.
  return windows.sort((a, b) => a[1] - a[0] - (b[1] - b[0]));
}

function checkSpan(titleTokens: string[], core: string[]): SpanCheck {
  const coreSet = new Set(core);

  for (const token of core) {
    if (!titleTokens.includes(token)) return { ok: false, missing: token };
  }

  const windows = minimalWindows(titleTokens, core);
  if (windows.length === 0) return { ok: false, missing: core[0] };

  let lastFailure: SpanCheck = { ok: false };
  for (const [lo, hi] of windows) {
    const result = inspectSpan(titleTokens, coreSet, lo, hi);
    if (result.ok) return result;
    lastFailure = result;
  }
  return lastFailure;
}

function inspectSpan(
  titleTokens: string[],
  coreSet: Set<string>,
  lo: number,
  hi: number,
): SpanCheck {
  // A two-product mixer is not this product.
  //
  //   "4x Case Break - 2026 Topps Pristine & Topps Chrome Baseball Hobby #1"
  //
  // normalizes "&" to "and", and the minimal window lands cleanly on
  // "topps chrome baseball" — so nothing inside the span looks wrong. But the
  // break is selling two products at once and its slot prices reflect both,
  // so attributing them to either one alone is a false positive. Caught by
  // the `and` abutting the window on either side, which also covers the
  // reverse order ("Chrome Baseball and Pristine").
  //
  // An `and` INSIDE a product name is unaffected, because it is inside the
  // span and SPAN_FILLER already allows it there ("Topps Allen and Ginter"
  // matches as its own product, were we to carry it).
  if (titleTokens[lo - 1] === 'and' || titleTokens[hi + 1] === 'and') {
    return { ok: false, qualifier: 'and (multi-product mixer)' };
  }

  for (let i = lo; i <= hi; i++) {
    const token = titleTokens[i];
    if (coreSet.has(token)) continue;
    if (SPAN_FILLER.has(token)) continue;
    if (isSeasonToken(token, titleTokens[i + 1])) continue;
    return { ok: false, intruder: token };
  }

  // The token immediately AFTER the span. Only one token is examined, not the
  // whole tail: a break title legitimately continues into configuration copy
  // ("Jumbo 8 Box Case Break #25 - PICK YOUR TEAM") and scanning all of it
  // would reject almost everything. But the word directly abutting the product
  // name is where a sub-line lives — "… Baseball Logofractor Edition",
  // "… Basketball Cactus Jack" — so that one position decides it.
  const next = titleTokens[hi + 1];
  if (
    next !== undefined &&
    !coreSet.has(next) &&
    !SPAN_FILLER.has(next) &&
    !POST_NAME_CONFIG.has(next) &&
    !isSeasonToken(next, titleTokens[hi + 2]) &&
    !/^\d+$/.test(next)
  ) {
    return { ok: false, qualifier: next };
  }

  return { ok: true };
}

/**
 * Match one break/show title against our active products.
 *
 * Season is checked when BOTH sides state one: a title that names no year
 * ("GILDED BASEBALL RELEASE DAY") can still match on tokens alone, because
 * breakers routinely drop the year on a current release. A title that names
 * a DIFFERENT year than the product is rejected — that is the 2025-vs-2026
 * Chrome Football case, and treating it as a match would hide exactly the
 * staleness we built this to see.
 */
export function matchBreakTitle(title: string, products: MatchableProduct[]): BreakMatch {
  const normalized = normalizeTitle(title);
  const titleTokens = normalized.split(' ').filter(Boolean);
  const titleSeasons = new Set(extractSeasons(normalized));

  const rejections: string[] = [];

  for (const product of products) {
    const productSeasons = extractSeasons(normalizeTitle(product.name));
    const seasonOk =
      titleSeasons.size === 0 ||
      productSeasons.length === 0 ||
      productSeasons.some(s => titleSeasons.has(s));

    const candidates: Array<{ core: string[]; confidence: MatchConfidence }> = [
      { core: coreTokens(product.name), confidence: 'exact' },
      ...(TITLE_ALIASES[product.slug] ?? []).map(core => ({
        core,
        confidence: 'alias' as MatchConfidence,
      })),
    ];

    for (const { core, confidence } of candidates) {
      if (core.length === 0) continue;
      const span = checkSpan(titleTokens, core);
      if (!span.ok) {
        // A trailing qualifier is worth reporting: it means the title names a
        // sub-line of a product we DO carry, which is a different onboarding
        // decision from "we have never heard of this".
        if (span.qualifier) {
          rejections.push(
            `${product.name}: title continues with "${span.qualifier}" — looks like a different line`
          );
        }
        continue;
      }

      if (!seasonOk) {
        rejections.push(
          `${product.name}: tokens match but season differs (title ${[...titleSeasons].join('/')})`
        );
        continue;
      }

      return {
        productId: product.id,
        productName: product.name,
        confidence,
        reason: confidence === 'alias' ? 'matched via alias' : 'matched on product name',
      };
    }
  }

  return {
    productId: null,
    productName: null,
    confidence: 'none',
    reason: rejections.length > 0 ? rejections[0] : 'no product in our catalog matches this title',
  };
}

/**
 * Words that mark the end of the product name and the start of break
 * configuration copy. "2026 Topps Chrome Football Jumbo Hobby Box Random
 * Division Group Break #5 - Steve" is one product described six ways; for
 * ranking a coverage gap we only want the product.
 */
const CONFIG_BOUNDARY = new Set(CONFIG_BOUNDARY_WORDS);

/**
 * Collapse a break title to the product it is selling, for grouping the
 * coverage gap. Returns a display-cased phrase, or null if the title has no
 * product-shaped prefix (plenty of live-show titles are pure hype:
 * "$20K CASE HIT CHASE W/ SEAN").
 */
export function productPhrase(title: string): string | null {
  const tokens = normalizeTitle(title).split(' ').filter(Boolean);
  const kept: string[] = [];

  for (let i = 0; i < tokens.length && kept.length < 7; i++) {
    const token = tokens[i];
    if (CONFIG_BOUNDARY.has(token)) break;

    if (/^\d+$/.test(token)) {
      const isYear = /^20\d{2}$/.test(token);
      // A two-digit number is only a season continuation when a four-digit
      // year came immediately before it ("2025 26"). Otherwise it is break
      // copy — the "10" in "10-Blaster Box" was landing in the phrase and
      // splitting one product into several groups.
      const isSeasonTail = /^\d{2}$/.test(token) && /^20\d{2}$/.test(kept[kept.length - 1] ?? '');
      if (!isYear && !isSeasonTail) break;
    }

    kept.push(token);
  }

  // A bare season, or nothing, is not a product name.
  const meaningful = kept.filter(t => !/^\d+$/.test(t));
  if (meaningful.length === 0) return null;

  const cased = kept.map(t => (/^\d/.test(t) ? t : t.charAt(0).toUpperCase() + t.slice(1)));

  // normalizeTitle flattened "2025-26" to "2025 26"; put the hyphen back so
  // the gap list reads the way the hobby writes a season.
  const out: string[] = [];
  for (let i = 0; i < cased.length; i++) {
    if (/^20\d{2}$/.test(cased[i]) && /^\d{2}$/.test(cased[i + 1] ?? '')) {
      out.push(`${cased[i]}-${cased[i + 1]}`);
      i++;
      continue;
    }
    out.push(cased[i]);
  }
  return out.join(' ');
}

/**
 * Does this phrase name a product, or is it just show copy?
 *
 * Live-platform titles are recurring show brands, not products — "EW NFL
 * MONDAY! PYTS AND BREAKS ALL DAY", "BIGGEST AND BEST CHARACTER BREAKS ON
 * FANATICS". Those were ranking ABOVE the real signal in the coverage gap
 * (six "Character Breaks" entries outranking five 2026 Chrome Football
 * breaks), which is exactly backwards: one is a product we should onboard,
 * the other is a weekly timeslot.
 *
 * A stated year is the cheap, reliable tell. Breakers drop plenty else from
 * a title but they lead with the year on anything they want found.
 */
export function phraseNamesProduct(phrase: string): boolean {
  return /\b20\d{2}\b/.test(phrase);
}
