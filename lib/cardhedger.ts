// CardHedger API client — server-side only, never expose the key to the browser

import { MODELS, EFFORT } from '@/lib/models';

const BASE_URL = 'https://api.cardhedger.com';
const API_KEY = process.env.CARDHEDGER_API_KEY!;

export interface TopMover {
  card_id: string;
  description: string;
  player: string;
  set: string;
  number: string;
  variant: string;
  category: string;
  category_group: string;
  set_type: string;
  rookie: boolean;
  gain: number;                  // multiplier — e.g. 1.99 = +99%
  '7 Day Sales': number;
  '30 Day Sales': number;
  prices: Array<{ grade: string; price: string }>;
}

export interface TopMoversResponse {
  cards: TopMover[];
  total_count: number;
  filtered_count: number;
  gain_threshold: number;
}

// Get cards with the highest positive price movement over the last week.
// Anomaly-filtered by CH (>= 500% gains are excluded).
// category: e.g. 'Baseball', 'Basketball', 'Football', 'Pokemon'
export async function getTopMovers(count = 100, category?: string): Promise<TopMoversResponse> {
  const url = new URL(`${BASE_URL}/v1/cards/top-movers`);
  url.searchParams.set('count', String(count));
  if (category) url.searchParams.set('category', category);

  const res = await fetch(url.toString(), {
    headers: { 'X-API-Key': API_KEY },
    next: { revalidate: 0 },
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`CardHedger top-movers failed: ${res.status} — ${text}`);
  }

  return res.json();
}

// CardHedger additions-summary — what CH added in a date window (their
// closest thing to a release feed; River pointed us here 2026-06-03).
// One row per (set, subset) added on a given day. Drives the Data Health
// "CH Additions" panel + the nightly cron that snapshots it.
export interface CHAdditionRow {
  category: string;
  set_name: string;
  subset: string;
  variants: string;       // comma-separated variant labels
  added_date: string;     // YYYY-MM-DD
  card_count: number;
}

export async function getAdditionsSummary(
  startDate: string,
  endDate?: string,
): Promise<CHAdditionRow[]> {
  const body: Record<string, unknown> = { start_date: startDate };
  if (endDate) body.end_date = endDate;
  const res = await post<{ data?: CHAdditionRow[] }>(
    '/v1/cards/additions-summary',
    body,
    { timeoutMs: 20_000 },
  );
  return (res.data ?? []).map(r => ({
    category: r.category ?? '',
    set_name: r.set_name ?? '',
    subset: r.subset ?? '',
    variants: r.variants ?? '',
    added_date: r.added_date ?? '',
    card_count: Number(r.card_count) || 0,
  }));
}

// Retry on 5xx, AbortError (timeout), and network errors. Don't retry on 4xx
// (auth/bad request won't fix themselves). Backoff is bounded so a worst-case
// 3-retry chain on a 30s-timeout fetch tops out around 36s — well within the
// 120-300s budgets of the routes that call us.
const RETRY_BACKOFF_MS = [500, 1500, 4500];

async function post<T>(
  path: string,
  body: Record<string, unknown>,
  // `signal` is a caller-owned AbortSignal used to bound the total time of
  // this call across all retries — e.g. the pricing-refresh worker passes
  // a signal that fires near its 295s graceful deadline so in-flight CH
  // calls (and their retry backoffs) abort instead of bleeding past the
  // function's 300s maxDuration. Combined with the per-call timeout via
  // `AbortSignal.any()` so whichever fires first wins.
  options?: { timeoutMs?: number; retry?: boolean; signal?: AbortSignal },
): Promise<T> {
  const shouldRetry = options?.retry !== false;
  const maxAttempts = shouldRetry ? RETRY_BACKOFF_MS.length + 1 : 1;
  const callerSignal = options?.signal;
  let lastErr: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    // Bail before issuing the request if the caller's deadline fired during
    // a previous backoff — no point burning another 10s timeout window when
    // we've already been told to stop.
    if (callerSignal?.aborted) {
      throw new Error(`CardHedger ${path} aborted by caller signal`);
    }

    try {
      // AbortSignal.any (Node 20+; Vercel default is Node 24) combines
      // both signals — whichever fires first cancels the fetch.
      const perCallTimeout = AbortSignal.timeout(options?.timeoutMs ?? 10_000);
      const combined = callerSignal
        ? AbortSignal.any([perCallTimeout, callerSignal])
        : perCallTimeout;

      const res = await fetch(`${BASE_URL}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        body: JSON.stringify(body),
        next: { revalidate: 0 },
        signal: combined,
      });

      if (!res.ok) {
        const text = await res.text().catch(() => res.statusText);
        const err = new Error(`CardHedger ${path} failed: ${res.status} — ${text}`);
        if (res.status >= 500 && res.status < 600 && attempt + 1 < maxAttempts) {
          console.warn(
            `[cardhedger] retry ${attempt + 1}/${RETRY_BACKOFF_MS.length} on ${path}: ${res.status}`,
          );
          // Respect caller deadline during backoff sleep — abort the wait
          // immediately rather than padding the worker timeline.
          await sleepUnlessAborted(RETRY_BACKOFF_MS[attempt], callerSignal);
          lastErr = err;
          continue;
        }
        throw err;
      }

      return res.json();
    } catch (err) {
      // Network errors (TypeError: fetch failed) and AbortError (timeout) are
      // retryable. Re-throw anything that already passed through the !res.ok
      // branch above without becoming retryable.
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const isNetwork = err instanceof TypeError;
      // If the caller's deadline fired, treat as final — no point retrying
      // when we've explicitly been told to stop. Differentiates "CH timed
      // out on us, try again" from "the worker is shutting down."
      if (callerSignal?.aborted) {
        throw new Error(`CardHedger ${path} aborted by caller signal`);
      }
      const isRetryable = isAbort || isNetwork;
      if (isRetryable && attempt + 1 < maxAttempts) {
        console.warn(
          `[cardhedger] retry ${attempt + 1}/${RETRY_BACKOFF_MS.length} on ${path}: ${(err as Error).message}`,
        );
        await sleepUnlessAborted(RETRY_BACKOFF_MS[attempt], callerSignal);
        lastErr = err;
        continue;
      }
      throw err;
    }
  }

  throw lastErr ?? new Error(`CardHedger ${path}: exhausted retries`);
}

// setTimeout that resolves on the timeout OR rejects immediately when the
// caller's signal aborts. Lets backoff sleeps short-circuit when the worker
// deadline fires mid-retry.
function sleepUnlessAborted(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('aborted'));
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(t);
      reject(new Error('aborted'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// Search response card shape from the API
interface CardHedgerSearchCard {
  card_id: string;
  player_name: string;
  set_name: string;
  number: string;
  variant: string;
  category: string;
  rookie: boolean;
  year: string;
  // Full CH card description — uniquely identifies inserts that share
  // (set, number, variant) with a base card. River flagged this on
  // 2026-05-20 as the canonical card-identity field. Empty string when
  // CH omits it on a given response shape.
  description: string;
  prices: Array<{ grade: string; price: string }>; // prices come back as strings
}

interface SearchResponse {
  /**
   * CH's match count -- NOT necessarily the true total. In pure-filter mode
   * (no `search` term) CH caps this at 10,000 and sets `count_capped`, and
   * `pages` is derived from the capped value, so a 51,132-card set reports
   * `count: 10000, pages: 100` at page_size 100 and pages 101+ come back
   * empty. Read `countCapped` before trusting either number.
   */
  count: number;
  pages: number;
  /**
   * CH truncated `count` (and therefore `pages`, and therefore the pageable
   * window). Anything that treats `count` as a total MUST check this.
   */
  countCapped: boolean;
  cards: CardHedgerSearchCard[];
}

// Raw CH card shape from /card-search — field names differ from our normalized form.
interface RawCardHedgerCard {
  card_id: string;
  player?: string;
  set?: string;
  number?: string;
  variant?: string;
  category?: string;
  rookie?: boolean;
  prices?: Array<{ grade: string; price: string }>;
  description?: string;
}

// CH omits `year` on card rows; derive it from the set name ("2025 Topps Finest…").
function yearFromSet(setName: string | undefined): string {
  const m = setName?.match(/\b(\d{4}(?:-\d{2})?)\b/);
  return m?.[1] ?? '';
}

// Normalize CH's `player` / `set` / missing-year payload into the shape the rest
// of the app consumes. Do this once, here — every caller reads `player_name` /
// `set_name` / `year` without caring about CH's quirks.
function normalizeCard(raw: RawCardHedgerCard): CardHedgerSearchCard {
  return {
    card_id: raw.card_id,
    player_name: raw.player ?? '',
    set_name: raw.set ?? '',
    number: raw.number ?? '',
    variant: raw.variant ?? '',
    category: raw.category ?? '',
    rookie: raw.rookie ?? false,
    year: yearFromSet(raw.set),
    description: raw.description ?? '',
    prices: raw.prices ?? [],
  };
}

async function cardSearch(
  body: Record<string, unknown>,
  options?: { timeoutMs?: number },
): Promise<SearchResponse> {
  const raw = await post<{
    count: number;
    pages: number;
    count_capped?: boolean;
    cards: RawCardHedgerCard[];
  }>('/v1/cards/card-search', body, options);
  return {
    count: raw.count,
    pages: raw.pages,
    // Default false rather than true: every pre-cap response omits the field,
    // and treating "absent" as "capped" would make every small set look broken.
    countCapped: raw.count_capped === true,
    cards: (raw.cards ?? []).map(normalizeCard),
  };
}

/**
 * How many cards CH actually holds for a set.
 *
 * Sends a `search` term alongside the `set` filter, which is what lifts CH's
 * 10,000-row cap: measured 2026-12-03, `{set}` alone returns
 * `count: 10000, count_capped: true` for 2026 Topps Chrome Football while
 * `{set, search}` returns `count: 51132, count_capped: false`, and paging the
 * latter to its last page yields exactly 51,132 cards all in that set. Below
 * the cap the two modes agree exactly (2025 Panini Donruss Football: 8,650
 * both ways), so this is a safe drop-in for counting and never under-reports.
 *
 * `capped` can still be true past CH's 100,000-result search window. No set we
 * track is close, but a caller sizing a pull must not assume otherwise.
 */
export async function getSetCardCount(
  setName: string,
  options?: { timeoutMs?: number },
): Promise<{ count: number; capped: boolean }> {
  const res = await cardSearch(
    { set: setName, search: setName, page: 1, page_size: 1 },
    options,
  );
  return { count: res.count ?? 0, capped: res.countCapped };
}

// Search for cards — returns card IDs + top grade prices in one call
export async function searchCards(query: string, sport?: string) {
  return cardSearch({ search: query, sport });
}

// ── Set-based catalog endpoints (per CardHedger, 2026-04-20) ──────────────────

// Discover canonical CH set names for a product before importing.
// Use this before getCardsBySet — set names must match exactly or the filter fails silently.
//
// CH's raw /set-search payload uses `name` (not `set_name`) and exposes a
// "30 Day Sales" signal instead of a card count. We normalize the shape here
// so every caller can use `set_name` / `thirty_day_sales` without caring
// about CH's field quirks.
export async function searchSets(query: string, category?: string) {
  const raw = await post<{
    sets: Array<{
      id: string;
      name: string;
      year: string;
      category: string;
      set_type?: string;
      image?: string;
      ['30 Day Sales']?: number;
    }>;
  }>('/v1/cards/set-search', { search: query, category, page_size: 20 });

  const sets = (raw.sets ?? []).map(s => ({
    set_name: s.name,
    year: s.year,
    category: s.category,
    thirty_day_sales: s['30 Day Sales'] ?? 0,
    image: s.image,
  }));

  return { sets };
}

// Paginate through every card in a set — replaces 1000+ individual player queries.
// Always call searchSets first to get the canonical set_name string.
// set_name must match CH's canonical name exactly — mismatch silently returns full corpus.
export async function getCardsBySet(
  setName: string,
  page = 1,
  pageSize = 100,
  options?: { timeoutMs?: number },
) {
  return cardSearch({ set: setName, page, page_size: pageSize }, options);
}

// Look up a graded card by cert number (PSA, BGS, SGC, etc.)
// Returns full card identity + chronological price history for that specific cert
export async function pricesByCert(cert: string) {
  return post<{
    cert_info: {
      grader: string;
      cert: string;
      grade: string;
      description: string;
      cert_details_cached?: string;
    };
    card: {
      card_id: string;
      description: string;
      player: string;
      set: string;
      number: string;
      variant: string;
      image: string;
      category: string;
    };
    prices: Array<{ closing_date: string; Grade: string; card_id: string; price: string }>;
  }>('/v1/cards/prices-by-cert', { cert });
}

// Get all graded and raw prices for a card
export async function getAllPrices(cardId: string) {
  return post<{ prices: Array<{ grade: string; price: string }> }>(
    '/v1/cards/all-prices-by-card',
    { card_id: cardId }
  );
}

// Get recent comps for a card.
// CardHedger's /v1/cards/comps actually returns
// `{ comp_price, high, low, count_used, raw_prices: [...] }` when
// `include_raw_prices: true` (and nothing list-shaped without it). The
// helper has historically been typed as `{ comps: [...] }`, which made
// every caller silently get an empty list. We translate the real shape
// back into the `{ comps: [...] }` API our callers expect, mapping
// `price → sale_price` and `price_source → platform`.
//
// The `days` param is documented but not honored by the endpoint; left
// here for forward compat.
export async function getComps(cardId: string, _days = 180, grade = 'Raw', count = 10) {
  type Raw = {
    raw_prices?: Array<{
      price: number;
      sale_date: string;
      price_source?: string | null;
      grade?: string | null;
    }> | null;
  };
  const res = await post<Raw>(
    '/v1/cards/comps',
    { card_id: cardId, grade, count, include_raw_prices: true }
  );
  const comps = (res.raw_prices ?? []).map(r => ({
    sale_price: Number(r.price),
    sale_date: r.sale_date,
    grade: r.grade ?? grade,
    platform: r.price_source ?? '',
  }));
  return { comps };
}

// Sales-weighted 90-day aggregate for a player+grade. Wraps
// `/v1/cards/90day-prices-by-grade`, which actually returns a paginated card
// list (`{ cards: [{ price, '90_day_sales', grade, ... }] }`) — NOT the
// `{ prices: [...] }` shape the previous version assumed. The old shape made
// every caller throw on `result.prices.find(...)`, which got swallowed by their
// try/catch and silently fell through to the default-priced rung. Returning a
// single aggregate object collapses the rollup into one place so callers don't
// repeat it.
//
// `category` is the CH parameter name (the endpoint ignores `sport`).
export async function get90DayPrices(
  search: string,
  grade: string,
  category?: string,
): Promise<{ avg_price: number; min_price: number; max_price: number; sale_count: number } | null> {
  type Card = { price?: string | number; '90_day_sales'?: number };
  const data = await post<{ cards?: Card[] }>(
    '/v1/cards/90day-prices-by-grade',
    { search, grade, category, page_size: 100 },
  );
  const cards = data.cards ?? [];
  let totalSales = 0;
  let weightedSum = 0;
  let minPrice = Infinity;
  let maxPrice = 0;
  for (const c of cards) {
    const sales = Number(c['90_day_sales'] ?? 0);
    const price = parseFloat(String(c.price ?? '0'));
    if (sales > 0 && price > 0) {
      totalSales += sales;
      weightedSum += sales * price;
      if (price < minPrice) minPrice = price;
      if (price > maxPrice) maxPrice = price;
    }
  }
  if (totalSales === 0) return null;
  return {
    avg_price: weightedSum / totalSales,
    min_price: minPrice === Infinity ? 0 : minPrice,
    max_price: maxPrice,
    sale_count: totalSales,
  };
}

// Per-player 90-day rollups across all of a player's existing cards in CH's
// catalog, aggregated per grade. Used by the pre-release page to show
// "what does this player's existing stuff currently do?" as proxy intel for
// products that haven't released yet.
//
// Implementation: 3 parallel calls (Raw / PSA 9 / PSA 10) to
// `/v1/cards/90day-prices-by-grade`, each pulling the first page of 100 cards
// (sorted by CH by sales volume by default — top 100 covers nearly all the
// volume for established players). Within each grade, aggregates a
// sales-weighted average price.
export async function getPlayer90DayStats(
  playerName: string,
  category?: string,
): Promise<{
  raw:   { avg: number | null; sales: number };
  psa9:  { avg: number | null; sales: number };
  psa10: { avg: number | null; sales: number };
}> {
  type Card = { price?: string | number; '90_day_sales'?: number };

  async function fetchGrade(grade: string): Promise<{ avg: number | null; sales: number }> {
    try {
      const data = await post<{ cards?: Card[] }>(
        '/v1/cards/90day-prices-by-grade',
        { search: playerName, grade, category, page_size: 100 },
      );
      const cards = data.cards ?? [];
      let totalSales = 0;
      let weightedSum = 0;
      for (const c of cards) {
        const sales = Number(c['90_day_sales'] ?? 0);
        const price = parseFloat(String(c.price ?? '0'));
        if (sales > 0 && price > 0) {
          totalSales += sales;
          weightedSum += sales * price;
        }
      }
      return {
        avg: totalSales > 0 ? weightedSum / totalSales : null,
        sales: totalSales,
      };
    } catch {
      return { avg: null, sales: 0 };
    }
  }

  const [raw, psa9, psa10] = await Promise.all([
    fetchGrade('Raw'),
    fetchGrade('PSA 9'),
    fetchGrade('PSA 10'),
  ]);
  return { raw, psa9, psa10 };
}

// Get price history by day (for charts)
export async function getPricesByDay(cardId: string, days = 90) {
  return post<{ prices: Array<{ date: string; price: number; grade: string }> }>(
    '/v1/cards/prices-by-card',
    { card_id: cardId, days }
  );
}

// Batch price estimates — up to 100 card/grade combos per call.
//
// CH's batch endpoint can take 5-20s per 100-item request under concurrent
// load. Default `post` timeout (10s) was aborting legit-but-slow chunks and
// zeroing out 100 variants at a time. Bumped to 30s per chunk here.
// Per-item Fair Market Value from CardHedger's correlated pricing service.
//
// Versus `batchPriceEstimate`, FMV returns a `method` string that explains
// how the value was derived (`direct` / `direct_indexed` / `correlated` /
// `segment_fallback_indexed` / `anchor_multiplier(_indexed)` / `no_data`
// / `cross_provider(_indexed)`), plus a `confidence` (0..1) and an optional
// `confidence_grade` (A/B/C). The `_indexed` variants mean a movement index
// was applied to a stale underlying price; methods other than `direct*` are
// model estimates rather than recent-sale aggregates.
//
// Max 100 items per request. Items with no underlying data return a
// well-formed row with `method: 'no_data'` and `price: null`.
//
// Use this anywhere we need to *display* a per-card per-grade price with
// the option to mark it as an estimate. For cached EV refresh we still
// favor `batchPriceEstimate` until we understand the ~18% directional
// drift surfaced by the 2026-05-20 at-scale experiment (see CHANGELOG).
export interface CardFmvResult {
  card_id: string;
  grade: string;
  price: number | null;
  price_low: number | null;
  price_high: number | null;
  confidence: number | null;
  method: string;
  confidence_grade?: string | null;
  freshness_days?: number | null;
  fmv_sample_count?: number | null;
  // Human-readable narrative explaining how the price was derived
  // (e.g. "Used 7d FMV ($2.29, Winsorized median of 7 daily prints)"
  // or "Estimated PSA 10 from the Raw price ($2.29, 0d old), translated
  // Raw→PSA 10 via Raw multiplier (×11.07)"). Added by CardHedger River
  // in the 2026-05-23/24 FMV revamp. Surfaced in the player drawer
  // tooltip on estimated cells so admin can see the model's reasoning
  // without leaving the page.
  price_explanation?: string | null;
}

export async function getCardFmvBatch(
  items: Array<{ card_id: string; grade: string }>,
  options?: { timeoutMs?: number },
): Promise<CardFmvResult[]> {
  if (items.length === 0) return [];
  if (items.length > 100) {
    throw new Error(`getCardFmvBatch: max 100 items per request (got ${items.length})`);
  }
  type RawRow = {
    card_id: string;
    grade?: string;
    price?: number | null;
    price_low?: number | null;
    price_high?: number | null;
    confidence?: number | null;
    method?: string;
    confidence_grade?: string | null;
    freshness_days?: number | null;
    fmv_sample_count?: number | null;
    price_explanation?: string | null;
    error?: string;
  };
  const result = await post<{ results: RawRow[] }>(
    '/v1/cards/card-fmv-batch',
    { items },
    { timeoutMs: options?.timeoutMs ?? 30_000 },
  );
  return result.results.map(r => ({
    card_id: r.card_id,
    grade: r.grade ?? '',
    price: r.price ?? null,
    price_low: r.price_low ?? null,
    price_high: r.price_high ?? null,
    confidence: r.confidence ?? null,
    method: r.method ?? (r.error ? 'error' : 'no_data'),
    confidence_grade: r.confidence_grade ?? null,
    freshness_days: r.freshness_days ?? null,
    fmv_sample_count: r.fmv_sample_count ?? null,
    price_explanation: r.price_explanation ?? null,
  }));
}

export async function batchPriceEstimate(
  items: Array<{ card_id: string; grade: string }>,
  // `signal` is forwarded to the underlying CH POST + retry chain so a
  // caller-level deadline (e.g. the pricing-refresh worker's 290s
  // guardrail) aborts every in-flight CH call immediately rather than
  // riding out the 10s-per-attempt × 3-retry chain past Vercel's 300s
  // function kill. See lib/pricing-refresh.ts.
  options?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<Array<{ card_id: string; price: number; price_low: number; price_high: number; confidence: number; success: boolean }>> {
  const result = await post<{
    results: Array<{
      card_id: string;
      price?: number;
      price_low?: number;
      price_high?: number;
      confidence?: number;
      error?: string;
    }>;
  }>(
    '/v1/cards/batch-price-estimate',
    { items },
    { timeoutMs: options?.timeoutMs ?? 30_000, signal: options?.signal },
  );

  return result.results.map(r => ({
    card_id: r.card_id,
    price: r.price ?? 0,
    price_low: r.price_low ?? 0,
    price_high: r.price_high ?? 0,
    confidence: r.confidence ?? 0,
    success: !r.error && (r.price ?? 0) > 0,
  }));
}

/**
 * Match a free-text query against the CardHedger card catalog using Claude.
 * Claude sees the top search results and reasons about which (if any) is the
 * correct match — handling abbreviations, synonym names, RC year validation, etc.
 *
 * Falls back to token-based scoring if the Claude call fails.
 *
 * @param query     - e.g. "Jacob Wilson Bowman Chrome 1 Refractor Auto"
 * @param sport     - optional sport filter: 'baseball' | 'basketball' | 'football'
 * @param playerName - used for fallback retry with minimal query (player + card number)
 * @param cardNumber - used for fallback retry
 */
export async function cardMatch(
  query: string,
  sport?: string,
  playerName?: string,
  cardNumber?: string,
  context?: string,
): Promise<{ card_id: string | null; confidence: number; topResult?: { player_name: string; set_name: string; variant: string; year: string; number: string } }> {
  let result = await searchCards(query, sport);
  let cards = (result.cards ?? []).slice(0, 10);

  // Fallback: if no results, retry with player name + card number only
  if (cards.length === 0 && playerName && cardNumber) {
    const fallbackQuery = `${playerName} ${cardNumber}`;
    result = await searchCards(fallbackQuery, sport);
    cards = (result.cards ?? []).slice(0, 10);
  }

  if (cards.length === 0) return { card_id: null, confidence: 0 };

  // Hard year filter: if the query contains a 4-digit year, discard any candidate
  // from a different year. A 2022 Bowman's Best card can never be a match for a
  // 2025 product. Only filter if results remain after filtering.
  const yearInQuery = query.match(/\b(20\d{2})\b/)?.[1];
  if (yearInQuery) {
    const yearFiltered = cards.filter(c => !c.year || c.year === yearInQuery);
    if (yearFiltered.length > 0) cards = yearFiltered;
  }

  const top = cards[0] as CardHedgerSearchCard & { player?: string; set?: string };
  const topResult = {
    player_name: top.player_name ?? top.player ?? '',
    set_name: top.set_name ?? top.set ?? '',
    variant: top.variant ?? '',
    year: top.year ?? '',
    number: top.number ?? '',
  };

  // Pre-Claude card-code bypass: skip Claude when the query contains a card code or
  // short card number. Two tiers of matching:
  //
  // Tier 1 — Exact number match: a CH candidate's number field exactly matches the
  // code in the query. Highest confidence (0.88).
  //
  // Tier 2 — Player-name fallback: code found in query but CH didn't expose a matching
  // number field (common for autograph sets like BMA-, BSA-, CA-). If playerName is
  // provided and the top CH candidate's player name matches, accept at 0.83 confidence.
  // Uses accent-normalized comparison so "Jesús" matches "Jesus".
  //
  // Code formats covered:
  //   - Alphanumeric-prefixed: BPA-JWI, B25-SS, B25-NK, TP-19, SG-3, BDC-170, BSA-JS
  //     (prefix starts with a letter but may contain digits, e.g. "B25")
  //   - Short numeric: 38, 1, 69 (\d{1,3} avoids matching the 4-digit year)
  //
  // When multiple candidates share the same number (different parallels),
  // prefer Base → Refractor → first available.
  const codeInQuery = query.match(/\b([A-Z][A-Z0-9]{0,4}-[A-Z0-9]+|\d{1,3})\b/);
  if (codeInQuery) {
    const code = codeInQuery[1];

    // Tier 1: exact number match
    const codeMatches = cards.filter(c => c.number === code);
    if (codeMatches.length > 0) {
      const best = codeMatches.find(c => c.variant?.toLowerCase() === 'base')
        ?? codeMatches.find(c => c.variant?.toLowerCase() === 'refractor')
        ?? codeMatches[0];
      return { card_id: best.card_id, confidence: 0.88, topResult };
    }

    // Tier 2: player-name fallback (CH didn't expose card number in results).
    // Compare first names only (accent-normalized) to avoid mismatches caused by
    // middle names, suffixes, or accented characters in the XLSX data.
    // Skip multi-player slash-delimited names — those are handled upstream by
    // reformulateQuery() and shouldn't reach here with playerName set.
    if (playerName && !playerName.includes('/') && cards.length > 0) {
      const norm = (s: string) =>
        s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const qFirst = norm(playerName).split(/\s+/)[0];
      const c0 = cards[0] as CardHedgerSearchCard & { player?: string };
      const chFirst = norm(c0.player_name ?? c0.player ?? '').split(/\s+/)[0];
      if (qFirst.length > 2 && qFirst === chFirst) {
        const best = cards.find(c => c.variant?.toLowerCase() === 'base')
          ?? cards.find(c => c.variant?.toLowerCase() === 'refractor')
          ?? cards[0];
        return { card_id: best.card_id, confidence: 0.83, topResult };
      }
    }
  }

  // Try Claude semantic matching first.
  try {
    const match = await claudeCardMatch(query, cards, context);
    if (match) return { ...match, topResult };
  } catch (err) {
    console.warn('[cardMatch] Claude fallback to token matcher:', err instanceof Error ? err.message : err);
  }

  // Fallback: token-based scoring against the top result.
  return { ...tokenCardMatch(query, cards[0]), topResult };
}

/** Token-based scorer — original logic, used as fallback. */
function tokenCardMatch(
  query: string,
  card: CardHedgerSearchCard
): { card_id: string; confidence: number } {
  const queryTokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const candidate = `${card.player_name} ${card.set_name} ${card.year}`.toLowerCase();
  const matched = queryTokens.filter(t => candidate.includes(t)).length;
  const confidence = queryTokens.length > 0 ? matched / queryTokens.length : 0;
  return { card_id: card.card_id, confidence };
}

/**
 * Claude semantic matcher against arbitrary candidate cards.
 *
 * Used by the v2 catalog-preload pipeline: caller provides in-set candidates from
 * the pre-loaded CatalogIndex, so Claude never sees fuzzy-fallback noise. Candidate
 * shape matches the REST search response, so we pass through the same Haiku prompt.
 */
export async function claudeCardMatchFromCandidates(
  query: string,
  candidates: Array<{
    card_id: string;
    player_name: string;
    set_name: string;
    year: string;
    variant: string;
    number: string;
    rookie: boolean;
    // Optional — populated since 2026-05-20 so Claude can disambiguate
    // collision pairs that share (set, number, variant) (e.g. base RC
    // vs. Red Rookie Redemption RC).
    description?: string;
  }>,
  context?: string,
): Promise<{ card_id: string; confidence: number } | null> {
  if (candidates.length === 0) return null;
  // Normalize shape — Haiku prompt expects CardHedgerSearchCard; pass-through works because
  // the only field the prompt uses beyond these is `prices`, which isn't referenced.
  return claudeCardMatch(query, candidates as unknown as CardHedgerSearchCard[], context);
}

/** Claude semantic matcher — reasons about which result best matches the query. */
async function claudeCardMatch(
  query: string,
  cards: CardHedgerSearchCard[],
  context?: string,
): Promise<{ card_id: string; confidence: number } | null> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

  // Render `description` only when populated (older cached catalog rows
  // pre-2026-05-20 won't have it). When present it uniquely identifies
  // (number, variant) collisions — e.g. "Munetaka Murakami 2026 Bowman
  // Baseball" (base RC) vs. "Munetaka Murakami 2026 Bowman Red Rookie
  // Redemption Baseball" (different insert, same #9 Base in the variant
  // column). Without it, two candidate rows look identical to Claude.
  const candidateList = cards
    .map((c, i) => {
      const base = `${i + 1}. card_id="${c.card_id}" | player="${c.player_name}" | set="${c.set_name}" | year="${c.year}" | variant="${c.variant}" | number="${c.number}" | rookie=${c.rookie}`;
      return c.description ? `${base} | description="${c.description}"` : base;
    })
    .join('\n');

  // Manufacturer context is injected between the role line and the query —
  // Claude reads the briefing before seeing what it needs to match.
  const contextBlock = context ? `\n${context}\n` : '';

  const prompt = `You are matching a sports card query to a CardHedger catalog entry.${contextBlock}
Query: "${query}"

Candidates:
${candidateList}

Which candidate (if any) is the correct match for this query?
Consider: player name variations, set name abbreviations, rookie card year alignment, variant synonyms (Auto = Autograph, RC = Rookie Card, etc.).
When two candidates share the same (set, number, variant), the description field is the tie-breaker — pick the one whose description best fits the query's set/insert context (e.g. "Red Rookie Redemption" in the description means a different insert than the base RC even when the variant column says "Base" on both).

Respond with JSON only — no explanation:
- If a match exists: {"card_id": "<id>", "confidence": <0.7 to 1.0>}
- If no candidate is a good match: {"card_id": null, "confidence": 0}`;

  const message = await client.messages.create({
    model: MODELS.cardMatch,
    output_config: { effort: EFFORT.cardMatch },
    max_tokens: 128,
    messages: [{ role: 'user', content: prompt }],
  }, { timeout: 10_000 });

  const text = (message.content[0] as { type: string; text: string }).text.trim();
  // Extract JSON object from response — handles markdown fences and trailing explanation text
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  const json = start !== -1 && end > start ? text.slice(start, end + 1) : text;

  let parsed: { card_id: string | null; confidence: number };
  try {
    parsed = JSON.parse(json) as { card_id: string | null; confidence: number };
  } catch {
    console.warn('[claudeCardMatch] JSON parse failed — raw response:', text, '| query:', query);
    throw new Error(`Claude returned unparseable response: ${text}`);
  }

  if (!parsed.card_id) {
    console.warn('[claudeCardMatch] no match — query:', query, '| confidence:', parsed.confidence);
    return null;
  }
  return { card_id: parsed.card_id, confidence: parsed.confidence };
}

/**
 * Compute EV from a prices array (grade/price pairs).
 * Prices come back as strings from the API — parse them.
 *
 * EV Low  = Raw price
 * EV Mid  = PSA 9 (or best mid-grade available)
 * EV High = PSA 10
 */
function evFromPrices(prices: Array<{ grade: string; price: string | number }>): { evLow: number; evMid: number; evHigh: number } {
  const priceMap: Record<string, number> = {};
  for (const p of prices) {
    priceMap[p.grade.toLowerCase()] = parseFloat(String(p.price)) || 0;
  }

  const find = (...candidates: string[]) => {
    for (const c of candidates) {
      const match = Object.entries(priceMap).find(([k]) => k.includes(c.toLowerCase()));
      if (match && match[1] > 0) return match[1];
    }
    return null;
  };

  const rawPrice  = find('raw', 'ungraded');
  const midPrice  = find('psa 9', 'bgs 9', 'sgc 9') ?? find('psa 8', '8');
  const highPrice = find('psa 10', 'bgs 10', 'sgc 10', 'pristine');

  return deriveEvLegs(rawPrice, midPrice, highPrice);
}

/**
 * Assemble the three EV legs from per-grade prices, ENFORCING low ≤ mid ≤ high.
 *
 * The three legs are not a confidence interval — they are a grade ladder
 * (Raw / PSA 9 / PSA 10) sourced from three INDEPENDENT CardHedger lookups.
 * Nothing used to constrain them relative to each other, so a single bad comp
 * on one grade escaped straight to the consumer player table. On 2026-11-29
 * that put Stephen Curry on 2025-26 Topps Chrome Basketball at
 * **EV Low $461,436 next to EV Mid $4,964**, with 121 inverted rows behind him
 * on active products. The row had full variant coverage, so the 2026-11-20
 * coverage guard passed it through.
 *
 * Two defences, in order:
 *
 * 1. DISCARD an implausible leg rather than keep it. A raw card selling above
 *    its own PSA 9, or a PSA 10 below its PSA 9, is a bad comp — a mismatched
 *    card, a lot sale, a typo — not a real price. We fall back to the
 *    heuristic multiplier, which is wrong by a known factor instead of wrong
 *    by 93×. Discarding is better than clamping here because clamping would
 *    silently keep a fabricated number at the boundary.
 * 2. CLAMP unconditionally afterwards, so the invariant holds no matter what
 *    any future caller passes in.
 *
 * Note this does NOT address the deeper modelling question — a break slot
 * yields a RAW card, so arguably Raw belongs at the centre and the graded
 * prices are conditional upside. That change would move every slot price and
 * belongs with the BACKLOG P0 fair-value rebuild, not here.
 */
export function deriveEvLegs(
  rawPrice: number | null,
  midPrice: number | null,
  highPrice: number | null,
): { evLow: number; evMid: number; evHigh: number } {
  // Police the CENTRE too, not just the wings.
  //
  // The first version of this function discarded an implausible low or high
  // and trusted midPrice unconditionally. That asymmetry let a different
  // fabricated number straight through: CardHedger returned `psa9 = exactly
  // 5000` on nine of Maxime Raynaud's cards — every psa9=5000 row in the
  // entire 157k-row cache is him — against a raw of $2.99 and a PSA 10 of
  // $32.10. His EV became 15.3% of a $4,632 case on one rookie, and because
  // low <= mid <= high still held, nothing flagged it.
  //
  // A real PSA 9 carries a grading premium over raw, and can exceed a stale
  // or thin PSA 10, so neither comparison alone is evidence. But a PSA 9 that
  // is >20x its OWN raw AND >20x its OWN PSA 10 is not a market — it is a
  // mis-parsed sale. The AND is what makes this safe: both independent
  // references have to disagree with it before we throw it away.
  const MID_OUTLIER_RATIO = 20;
  const midIsFabricated =
    midPrice != null && midPrice > 0 &&
    rawPrice != null && rawPrice > 0 &&
    highPrice != null && highPrice > 0 &&
    midPrice > rawPrice * MID_OUTLIER_RATIO &&
    midPrice > highPrice * MID_OUTLIER_RATIO;

  if (midIsFabricated) midPrice = null;

  const evMid = midPrice ?? rawPrice ?? 0;

  // A leg that merely CROSSES the centre is not automatically a bad comp.
  // Measured over ch_price_cache: raw > psa9 on 6,736 of 70,082 cards (9.6%)
  // and psa10 < psa9 on 7,641 of 107,329 (7.1%) — far too common to all be
  // typos. Where the two legs are within ~20% of each other it is a real
  // market state: heavy graded supply with thin raw comps, or a stale PSA 10.
  // So only a leg that crosses the centre by a WIDE margin is discarded; a
  // near-miss is clamped to the centre, which keeps the observed number's
  // information without breaking the invariant.
  const NEAR_MISS = 2;

  let evLow: number;
  if (rawPrice != null && rawPrice > 0) {
    // Symmetric with the evHigh branch below, and for the same reason. The
    // earlier version substituted 0.35 x mid whenever raw sat far above the
    // centre, on the grounds that moving DOWN is conservative. That is the
    // same fabrication evHigh refuses, pointed the other way: raw $100 with a
    // PSA 9 of $40 rendered EV Low $14, under a tooltip that calls it the
    // ungraded sale price. Conservative is not the same as honest, and a
    // discarded observation is discarded whichever way it moves the number.
    // Clamp to the centre instead -- it keeps the observation's information
    // and still satisfies low <= mid.
    evLow = Math.min(rawPrice, evMid);
  } else {
    evLow = Math.round(evMid * 0.35);
  }

  let evHigh: number;
  if (highPrice != null && highPrice > 0) {
    // When an observed PSA 10 sits below the centre, do NOT substitute
    // 2.5 x mid: that replaces a real observed price with a larger invented
    // one (median +$111 across 7,641 cards), which is fabricating upward on
    // the exact surface -- "Upside" on the player table, and the EV/Upside
    // pair fed into the written break advice -- where an inflated number is
    // most persuasive. Clamp to the centre instead: we have no credible
    // evidence of upside above mid, and saying so is honest.
    evHigh = highPrice < evMid ? evMid : highPrice;
  } else {
    evHigh = Math.round(evMid * 2.5);
  }

  // Belt and braces: the invariant holds even if a caller hands us something
  // the rules above didn't anticipate.
  evLow = Math.min(evLow, evMid);
  evHigh = Math.max(evHigh, evMid);

  return {
    evLow: Math.round(evLow),
    evMid: Math.round(evMid),
    evHigh: Math.round(evHigh),
  };
}

/**
 * Search for a player card and compute EV in a single API call.
 * Returns the card_id alongside EV so the caller can persist it.
 */
export async function searchAndComputeEV(
  query: string
): Promise<{ cardId: string; evLow: number; evMid: number; evHigh: number } | null> {
  const result = await searchCards(query);
  const card = result.cards?.[0];
  if (!card) return null;

  const ev = evFromPrices(card.prices ?? []);
  return { cardId: card.card_id, ...ev };
}

/**
 * Compute EV for a known card ID using the full all-prices-by-card endpoint.
 * Also falls back to comps median if grade prices are sparse.
 * Use this for refreshes when we already have the card ID stored.
 */
export async function computeLiveEV(cardId: string): Promise<{ evLow: number; evMid: number; evHigh: number }> {
  const [pricesResult, compsResult] = await Promise.allSettled([
    getAllPrices(cardId),
    getComps(cardId, 90),
  ]);

  const prices = pricesResult.status === 'fulfilled' ? pricesResult.value.prices : [];
  const comps = compsResult.status === 'fulfilled' ? compsResult.value.comps : [];

  const priceMap: Record<string, number> = {};
  for (const p of prices) {
    priceMap[p.grade.toLowerCase()] = parseFloat(String(p.price)) || 0;
  }

  const findGrade = (...candidates: string[]) => {
    for (const c of candidates) {
      const match = Object.entries(priceMap).find(([k]) => k.includes(c.toLowerCase()));
      if (match && match[1] > 0) return match[1];
    }
    return null;
  };

  const rawPrice = findGrade('raw', 'ungraded') ?? null;
  const midPrice = findGrade('psa 9', 'bgs 9', 'sgc 9') ?? findGrade('psa 8', '8') ?? null;
  const highPrice = findGrade('psa 10', 'bgs 10', 'sgc 10', 'pristine') ?? null;

  const compPrices = comps.map(c => c.sale_price).filter(p => p > 0).sort((a, b) => a - b);
  const compMedian = compPrices.length > 0
    ? compPrices[Math.floor(compPrices.length / 2)]
    : null;

  // This site was missed when deriveEvLegs landed, despite that commit
  // claiming "every assembly site" — it was not. computeLiveEV writes into
  // pricing_cache on the NON-HYDRATED rung (lib/pricing-refresh.ts and
  // lib/analysis.ts), i.e. exactly the players with no variant coverage,
  // which is also the population the 2026-11-20 coverage guard cannot
  // protect. The Stephen Curry defect class stayed reachable here.
  //
  // Note evMid can come from compMedian while evLow comes from rawPrice —
  // two independent sources with nothing ordering them, which is the same
  // shape of bug.
  return deriveEvLegs(rawPrice, midPrice ?? compMedian, highPrice);
}
