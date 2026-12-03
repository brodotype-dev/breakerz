// Breaker slot asks — what breakers actually charge per spot, pulled from
// their own storefronts.
//
// MARKET DATA, NOT CATALOG TRUTH. CardHedger stays the source of truth for
// what a card is worth. This module records what a breaker is *asking* for a
// team or player slot, which is a different quantity and often a wrong one —
// and that gap is the product. Nothing written here reaches the pricing
// engine: `market_observations.asking_price` is read in exactly two places,
// the consumer side-by-side panel (lib/break-page-data.ts) and the AI verdict
// narrative (lib/observation-context.ts, behind a flag that is currently
// off). `lib/engine.ts` never reads it. Keep it that way.
//
// Why Shopify instead of scraping
// -------------------------------
// Break storefronts on Shopify publish their own catalog as JSON, so there is
// no HTML parsing, no LLM, no vision step and no Firecrawl credit:
//
//   GET /collections/{handle}/products.json?limit=250&page=N
//   GET /products.json?limit=250&page=N
//
// One break is one product. One SLOT is one variant. A pick-your-team break is
// 30 variants ("Los Angeles Dodgers", $436.99); a pick-your-player break can
// be 187 ("LAD - Shohei Ohtani", $514.99). That vector is the signal — a 29x
// spread between the top and bottom slot of one break is the compression
// curve measured rather than assumed.
//
// Three facts learned by measuring the live feeds (2026-12-01), each of which
// the obvious implementation gets wrong:
//
//   1. `/products.json` carries BOTH `price` and `available` on every variant,
//      so a whole board costs 1-6 requests regardless of size. The per-product
//      `/products/{handle}.js` endpoint is unnecessary. The confusing bit that
//      sends people to `.js`: the SINGLE-product `/products/{handle}.json`
//      form returns `available: null`.
//   2. `/products.json` prices are decimal STRINGS ("629.00"); `.js` prices
//      are integer CENTS (62900). Mixing those up is a 100x pricing error, so
//      `parseAskPrice` is the single parse site and rejects anything that is
//      not a plain decimal.
//   3. The Shopify option name is useless as a slot classifier. Layton labels
//      all 888 of its boards with Shopify's default `Title`; TFF uses `SPOT`;
//      Mojobreak uses eleven different names. So slot type is decided by
//      matching the label against OUR roster — which also means a merch
//      product (Color / Size variants) can never be mistaken for a break.

import { supabaseAdmin } from '@/lib/supabase';
import { matchBreakTitle, type MatchableProduct } from '@/lib/break-feed-match';
import { deriveSourceType, type SlotComposition } from '@/lib/types';
import { errText } from '@/lib/format-error';
import { asNullableJson } from '@/lib/json';

/** The feed `kind` is the protocol, not the shop — see the per-source migration. */
const SHOPIFY_BREAKS_KIND = 'shopify_breaks';

/** Shopify caps `limit` at 250. */
const PAGE_LIMIT = 250;

/**
 * Hard page cap per shop. Layton's whole catalog is 6 pages; this stops a
 * mis-configured source from walking a 100-page store forever.
 */
const MAX_PAGES = 12;

/**
 * A product needs at least this many variants to be a break candidate. Below
 * it the roster test has too little to work with and the product is almost
 * certainly a single or a sealed box.
 */
const MIN_SLOTS = 12;

/**
 * ...and at least this share of its variants must look like a slot. Both
 * halves are load-bearing: the count alone admits a hoodie with 82 Color/Size
 * variants, and the share alone admits a 2-variant product naming a team.
 */
const MIN_SLOT_SHARE = 0.6;

/**
 * Observations expire on the same 14-day clock as a Discord `/break-price`
 * capture, so the consumer side-by-side treats both identically.
 */
const OBSERVATION_TTL_DAYS = 14;

/**
 * Nightly pulls skip frozen archive boards. A shop that keeps completed breaks
 * published (Layton: 851 of them) would otherwise re-write ~25k unchangeable
 * rows every night. Archive ingestion is a deliberate one-off.
 */
const ARCHIVE_STALE_DAYS = 10;

export type SlotType = 'team' | 'player' | 'other';

export interface ShopSource {
  id: string;
  /** Shop slug — stable, and what `breaker_slot_asks.shop` stores. */
  identifier: string;
  baseUrl: string;
  /** NULL = paginate the whole catalog (shops that never collect the archive). */
  collectionHandle: string | null;
  label: string | null;
}

export interface SlotAsk {
  slotType: SlotType;
  /** The shop's own label, verbatim. */
  slotLabel: string;
  askPrice: number;
  isAvailable: boolean | null;
}

export interface BreakerBreak {
  shop: string;
  /** Shopify product id — stable, and what upcoming_breaks.source_ref uses. */
  breakRef: string;
  title: string;
  url: string;
  sport: string | null;
  /** 'pyt' | 'pyp' | null */
  configuration: string | null;
  composition: SlotComposition;
  slots: SlotAsk[];
  /** False when every slot is claimed — a frozen, completed board. */
  isLive: boolean;
  updatedAt: string | null;
  raw: unknown;
}

export interface BreakerAsksSummary {
  shopsProcessed: number;
  breaksSeen: number;
  breaksSkippedArchived: number;
  slotsSeen: number;
  slotAskRowsWritten: number;
  matchedBreaks: number;
  unmatchedBreaks: number;
  teamsResolved: number;
  playersResolved: number;
  slotsUnresolved: number;
  observationsWritten: number;
  observationsSkippedUnchanged: number;
  errors: Array<{ shop: string; message: string }>;
}

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------

interface ShopifyVariant {
  id?: number;
  title?: string;
  /** Decimal STRING on /products.json. */
  price?: string | number;
  available?: boolean;
}

interface ShopifyProduct {
  id?: number;
  title?: string;
  handle?: string;
  product_type?: string;
  updated_at?: string;
  variants?: ShopifyVariant[];
}

/**
 * The single price parse site. `/products.json` hands back a decimal string;
 * anything else means the payload shape changed (or we were pointed at the
 * cents-valued `.js` form), and guessing would be wrong by 100x.
 */
export function parseAskPrice(
  raw: string | number | undefined,
  context: string
): number | null {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    throw new Error(`${context}: expected a decimal price string, got ${JSON.stringify(raw)}`);
  }
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return null;
  // A slot ask above this is not a slot ask. Catches a cents payload slipping
  // in (a $69 slot would read 6900) before it poisons an average.
  if (n > 50000) {
    throw new Error(`${context}: implausible slot ask ${n} — cents payload?`);
  }
  return n;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      // Generic client name. Never identify the user or the project to a
      // third-party host.
      'User-Agent': 'BreakIQ/1.0 (+market-research)',
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} for ${url}: ${body.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

/**
 * Walk a shop's product feed. A collection handle narrows it to a curated
 * breaks collection; without one we walk the whole catalog, which is the only
 * way to reach an archive the shop never collected.
 *
 * Stops on an empty or short page rather than trusting a declared total:
 * `products_count` on `/collections.json` is stale and lies — one shop claims
 * 8,261 products on a collection that returns 1.
 */
async function fetchShopProducts(source: ShopSource): Promise<ShopifyProduct[]> {
  const base = source.collectionHandle
    ? `${source.baseUrl}/collections/${source.collectionHandle}/products.json`
    : `${source.baseUrl}/products.json`;

  const out: ShopifyProduct[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const body = await getJson<{ products?: ShopifyProduct[] }>(
      `${base}?limit=${PAGE_LIMIT}&page=${page}`
    );
    const products = body.products ?? [];
    if (products.length === 0) break;
    out.push(...products);
    if (products.length < PAGE_LIMIT) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Slot classification
// ---------------------------------------------------------------------------

/**
 * Catch-all buckets. These carry a real price and belong in the raw table —
 * "All Other Players, $99.95" is market structure — but must never resolve to
 * an entity, because pinning a bucket price on one player fabricates an
 * observation.
 */
const CATCH_ALL_RE = /\ball\s+other|\beveryone\s+else|\bthe\s+field\b|\brandom\b/i;

/**
 * Multi-entity slots: "Miguel Cabrera & Sandy Alcantara",
 * "Albert Pujols / Rogers Hornsby", "Aaron Judge & All Others". One price
 * covering several people cannot be attributed to any one of them — the same
 * reasoning that makes the checklist importer flag combined-name rows
 * `insert_only`.
 */
const MULTI_ENTITY_RE = /\s(?:&|\/|\+|and)\s/i;

/** Merch dimensions. A product whose variants are these is not a break. */
const MERCH_LABEL_RE =
  /^(x{0,3}s|x{0,3}l|m|one size|\d{1,2}(\.\d)?|black|white|navy|grey|gray|red|blue|default title)$/i;

/**
 * Shop team labels that differ from `players.team`.
 *
 * The exact-match claim held for every baseball label and 29 of 30 basketball
 * labels; this is the one that did not. Kept as an explicit, greppable table
 * rather than a fuzzy matcher for the same reason TITLE_ALIASES in
 * lib/break-feed-match.ts is: a near-miss matcher that is right 95% of the
 * time attributes someone else's ask the other 5%, and an unresolved ask is
 * strictly safer than a misattributed one.
 *
 * Add an entry only after seeing the label in a real feed. Keyed on the shop's
 * spelling, valued with ours.
 */
const TEAM_ALIASES: Record<string, string> = {
  // The Ballers Bank, 2026-27 Topps Basketball (observed 2026-12-01).
  'LA Clippers': 'Los Angeles Clippers',
};

/**
 * The canonical team name for a shop's label, or null if we do not carry it.
 * One place so classification and resolution can never disagree about whether
 * a label is a team.
 */
export function canonicalTeam(label: string, knownTeams: Set<string>): string | null {
  const trimmed = label.trim();
  if (knownTeams.has(trimmed)) return trimmed;
  const aliased = TEAM_ALIASES[trimmed];
  if (aliased && knownTeams.has(aliased)) return aliased;
  return null;
}

/** `LAD - Shohei Ohtani` -> `Shohei Ohtani`. Leaves plain labels untouched. */
export function stripTeamPrefix(label: string): string {
  return label.replace(/^[A-Z]{2,4}\s*-\s*/, '').trim();
}

/** Does this label look like a `XXX - Name` player slot? */
export function looksLikePlayerSlot(label: string): boolean {
  return /^[A-Z]{2,4}\s*-\s*\S/.test(label);
}

/**
 * Classify one slot label.
 *
 * Driven by OUR roster rather than the shop's option name, because the option
 * name is unreliable across shops (Layton uses `Title` on all 888 of its
 * boards). A side benefit: merch can never be mistaken for a break, since
 * "XL" is neither a team we know nor a player-shaped label.
 */
export function classifySlot(label: string, knownTeams: Set<string>): SlotType {
  const trimmed = label.trim();
  if (!trimmed || MERCH_LABEL_RE.test(trimmed)) return 'other';
  if (CATCH_ALL_RE.test(trimmed) || MULTI_ENTITY_RE.test(trimmed)) return 'other';
  if (canonicalTeam(trimmed, knownTeams)) return 'team';
  if (looksLikePlayerSlot(trimmed)) return 'player';
  return 'other';
}

/**
 * Is this product a break at all? Needs enough variants, and enough of them
 * must look like slots.
 */
export function looksLikeBreak(
  variants: Array<{ title?: string }>,
  knownTeams: Set<string>
): boolean {
  if (variants.length < MIN_SLOTS) return false;
  let slotLike = 0;
  for (const v of variants) {
    const label = (v.title ?? '').trim();
    if (!label) continue;
    const t = classifySlot(label, knownTeams);
    if (t === 'team' || t === 'player') slotLike++;
  }
  return slotLike / variants.length >= MIN_SLOT_SHARE;
}

/**
 * Case composition from the break title. The whole break is one case of one
 * format, so composition is a single key with a count of 1 — matching how
 * `configToComposition` encodes one case of one format. A title stating no
 * format yields `{}`, which the ranking helpers read as "unknown" rather than
 * guessing hobby.
 */
export function compositionFromTitle(title: string): SlotComposition {
  const lower = title.toLowerCase();
  if (/\bjumbo\b/.test(lower)) return { jumbo: 1 };
  if (/breaker'?s?\s+delight|\bdelight\b/.test(lower)) return { bd: 1 };
  if (/\bhobby\b/.test(lower)) return { hobby: 1 };
  return {};
}

export function configurationFromBreakTitle(title: string): string | null {
  const lower = title.toLowerCase();
  if (/pick\s+your\s+player|\bpyp\b/.test(lower)) return 'pyp';
  if (/pick\s+your\s+team|\bpyt\b/.test(lower)) return 'pyt';
  return null;
}

function sportFromProduct(title: string, productType: string | null): string | null {
  const hay = `${title} ${productType ?? ''}`.toLowerCase();
  if (/\bbasketball\b|\bnba\b/.test(hay)) return 'basketball';
  if (/\bbaseball\b|\bmlb\b/.test(hay)) return 'baseball';
  if (/\bfootball\b|\bnfl\b/.test(hay)) return 'football';
  if (/\bhockey\b|\bnhl\b/.test(hay)) return 'hockey';
  if (/\bsoccer\b|\bfifa\b|premier\s+league/.test(hay)) return 'soccer';
  return null;
}

/** Every break-shaped product on one shop's feed, with its full ask vector. */
export async function fetchShopBreaks(
  source: ShopSource,
  knownTeams: Set<string>
): Promise<BreakerBreak[]> {
  const products = await fetchShopProducts(source);
  const out: BreakerBreak[] = [];

  for (const p of products) {
    if (!p.id || !p.title) continue;
    const variants = p.variants ?? [];
    if (!looksLikeBreak(variants, knownTeams)) continue;

    const slots: SlotAsk[] = [];
    for (const v of variants) {
      const label = (v.title ?? '').trim();
      if (!label) continue;
      const price = parseAskPrice(v.price, `${source.identifier}/${p.handle}/${label}`);
      if (price === null) continue;
      slots.push({
        slotType: classifySlot(label, knownTeams),
        slotLabel: label,
        askPrice: price,
        isAvailable: typeof v.available === 'boolean' ? v.available : null,
      });
    }
    if (slots.length === 0) continue;

    out.push({
      shop: source.identifier,
      breakRef: String(p.id),
      title: p.title,
      url: `${source.baseUrl}/products/${p.handle}`,
      sport: sportFromProduct(p.title, p.product_type ?? null),
      configuration: configurationFromBreakTitle(p.title),
      composition: compositionFromTitle(p.title),
      slots,
      isLive: slots.some(s => s.isAvailable !== false),
      updatedAt: p.updated_at ?? null,
      raw: {
        handle: p.handle,
        id: p.id,
        title: p.title,
        product_type: p.product_type ?? null,
        updated_at: p.updated_at ?? null,
      },
    });
  }

  return out;
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------
//
// Slot labels have to become our entities before an ask can mean anything.
// Two happy accidents make this deterministic rather than fuzzy:
//
//   Teams   — shops write team names exactly the way `players.team` does
//             ("Los Angeles Dodgers", "Athletics", "St. Louis Cardinals").
//             Verified against our full baseball + basketball vocabulary on
//             2026-12-01: exact string equality, no mapping table needed.
//   Players — 103 of the 186 pick-your-player labels on the live Bowman
//             Chrome break already match `players.name` exactly, with no
//             nickname handling at all.
//
// Exact-match only, on purpose. A fuzzy matcher would buy a few more rows and
// risk attributing a $515 ask to the wrong player, which is strictly worse
// than recording the ask unresolved: an unresolved ask is still readable
// market structure, a misattributed one is a lie the delta math then averages.

export interface ResolutionIndex {
  teams: Set<string>;
  /** lowercased player name -> distinct player ids carrying that name */
  playersByName: Map<string, Set<string>>;
  /** `${productId}:${playerId}` for players actually on that product */
  playerOnProduct: Set<string>;
}

export async function loadResolutionIndex(): Promise<ResolutionIndex> {
  const teams = new Set<string>();
  const playersByName = new Map<string, Set<string>>();
  const playerOnProduct = new Set<string>();

  // Paginated with a stable order (CLAUDE.md gotcha #14 — a `.range()` loop
  // with no `.order()` silently dupes and drops rows across page boundaries).
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .from('player_products')
      .select('product_id, player_id, players!inner(name, team), products!inner(is_active)')
      .eq('products.is_active', true)
      .order('player_id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = data ?? [];
    if (rows.length === 0) break;

    for (const row of rows) {
      // `product_id` / `player_id` are schema-nullable but never null in
      // practice (0 of 13,513 rows each); the guard can't skip a real row.
      if (!row.product_id || !row.player_id) continue;
      const name = row.players?.name?.trim();
      const team = row.players?.team?.trim();
      // A team string with a slash is a dual-team checklist artifact
      // ("Athletics/Atlanta Braves"), not a team you can buy a slot in.
      if (team && !team.includes('/')) teams.add(team);
      if (name) {
        const key = name.toLowerCase();
        const set = playersByName.get(key) ?? new Set<string>();
        set.add(row.player_id);
        playersByName.set(key, set);
      }
      playerOnProduct.add(`${row.product_id}:${row.player_id}`);
    }

    if (rows.length < PAGE) break;
  }

  return { teams, playersByName, playerOnProduct };
}

export interface ResolvedSlot {
  resolvedTeam: string | null;
  resolvedPlayerId: string | null;
  /** Why this slot did not resolve, for the admin surface. */
  reason: string | null;
}

export function resolveSlot(
  slot: SlotAsk,
  index: ResolutionIndex,
  matchedProductId: string | null
): ResolvedSlot {
  if (slot.slotType === 'other') {
    return { resolvedTeam: null, resolvedPlayerId: null, reason: 'catch-all or multi-entity slot' };
  }

  if (slot.slotType === 'team') {
    // Store OUR canonical spelling, not the shop's, so scope_team always
    // joins against players.team.
    const canonical = canonicalTeam(slot.slotLabel, index.teams);
    if (canonical) {
      return { resolvedTeam: canonical, resolvedPlayerId: null, reason: null };
    }
    return {
      resolvedTeam: null,
      resolvedPlayerId: null,
      reason: `team "${slot.slotLabel}" is not in our roster vocabulary`,
    };
  }

  const name = stripTeamPrefix(slot.slotLabel);
  const candidates = index.playersByName.get(name.toLowerCase());
  if (!candidates || candidates.size === 0) {
    return { resolvedTeam: null, resolvedPlayerId: null, reason: `no player named "${name}"` };
  }
  if (candidates.size > 1) {
    // Two different people share this name in our data. Guessing would
    // attribute someone else's ask; leave it raw.
    return {
      resolvedTeam: null,
      resolvedPlayerId: null,
      reason: `"${name}" is ambiguous (${candidates.size} players)`,
    };
  }

  const playerId = [...candidates][0];
  // An ask only becomes an observation against the product it was sold for.
  // A name that exists in our data but not on THIS product is not a valid
  // target — that is how you end up pricing a 2026 Bowman slot off a 2024
  // roster entry.
  if (matchedProductId && !index.playerOnProduct.has(`${matchedProductId}:${playerId}`)) {
    return {
      resolvedTeam: null,
      resolvedPlayerId: playerId,
      reason: `"${name}" is not on the matched product's roster`,
    };
  }
  return { resolvedTeam: null, resolvedPlayerId: playerId, reason: null };
}

// ---------------------------------------------------------------------------
// Persist
// ---------------------------------------------------------------------------

const CHUNK = 200; // CLAUDE.md gotcha #11 — Kong's ~8KB URL cap.

interface PriorAsk {
  askPrice: number;
  observationId: string | null;
}

/**
 * The last ask we recorded for each slot of these breaks, so a repeat pull of
 * an unchanged board does not mint a fresh observation every night.
 *
 * This matters more than it looks. The raw table WANTS one row per pull —
 * that is the sell-through curve. `market_observations` does not: 30 identical
 * Dodgers rows would quietly weight one long-lived break 30x in the delta
 * stats, which is a measurement bug dressed up as data. So the raw series is
 * unconditional and the observation is change-gated.
 */
async function loadPriorAsks(
  shop: string,
  breakRefs: string[]
): Promise<Map<string, PriorAsk>> {
  const out = new Map<string, PriorAsk>();
  if (breakRefs.length === 0) return out;

  const since = new Date(Date.now() - 45 * 24 * 3600 * 1000).toISOString();

  for (let i = 0; i < breakRefs.length; i += CHUNK) {
    const slice = breakRefs.slice(i, i + CHUNK);
    const { data, error } = await supabaseAdmin
      .from('breaker_slot_asks')
      .select('break_ref, slot_label, ask_price, observation_id, observed_at')
      .eq('shop', shop)
      .in('break_ref', slice)
      .gte('observed_at', since)
      .order('observed_at', { ascending: false });
    if (error) throw error;

    for (const row of (data ?? []) as Array<{
      break_ref: string;
      slot_label: string;
      ask_price: number | string;
      observation_id: string | null;
    }>) {
      const key = `${row.break_ref}::${row.slot_label}`;
      // Ordered newest-first, so the first sighting of a key is the latest.
      if (out.has(key)) continue;
      out.set(key, { askPrice: Number(row.ask_price), observationId: row.observation_id });
    }
  }

  return out;
}

export interface RefreshOptions {
  /**
   * Include completed/archived breaks. Off by default: a shop that keeps its
   * archive published would otherwise re-write ~25k frozen rows every night.
   * Turn it on for a deliberate one-off backfill.
   */
  includeArchive?: boolean;
  /** Limit to one shop slug. */
  onlyShop?: string;
}

/**
 * Pull every active Shopify break storefront, record each slot ask, and
 * project the attributable ones into `market_observations`.
 *
 * Deliberately NOT gated on a product match. Zero of the four live Ballers
 * Bank breaks matched an active product when this shipped, and a match-gated
 * pull would have written nothing and looked broken — when in fact it was
 * reporting, correctly, that our catalog is a release cycle behind the market.
 * The raw asks are useful on their own; the observation projection is the half
 * that needs coverage.
 */
export async function refreshBreakerAsks(
  options: RefreshOptions = {}
): Promise<BreakerAsksSummary> {
  const { includeArchive = false, onlyShop } = options;

  const summary: BreakerAsksSummary = {
    shopsProcessed: 0,
    breaksSeen: 0,
    breaksSkippedArchived: 0,
    slotsSeen: 0,
    slotAskRowsWritten: 0,
    matchedBreaks: 0,
    unmatchedBreaks: 0,
    teamsResolved: 0,
    playersResolved: 0,
    slotsUnresolved: 0,
    observationsWritten: 0,
    observationsSkippedUnchanged: 0,
    errors: [],
  };

  let sourceQuery = supabaseAdmin
    .from('break_feed_sources')
    .select('id, identifier, label, base_url, collection_handle')
    .eq('kind', SHOPIFY_BREAKS_KIND)
    .eq('is_active', true);
  if (onlyShop) sourceQuery = sourceQuery.eq('identifier', onlyShop);

  const { data: sourceRows, error: sourcesError } = await sourceQuery;
  if (sourcesError) throw sourcesError;

  const sources: ShopSource[] = ((sourceRows ?? []) as Array<{
    id: string;
    identifier: string;
    label: string | null;
    base_url: string | null;
    collection_handle: string | null;
  }>)
    .filter(r => Boolean(r.base_url))
    .map(r => ({
      id: r.id,
      identifier: r.identifier,
      label: r.label,
      baseUrl: (r.base_url as string).replace(/\/+$/, ''),
      collectionHandle: r.collection_handle,
    }));

  if (sources.length === 0) return summary;

  const { data: productRows, error: productsError } = await supabaseAdmin
    .from('products')
    .select('id, name, slug')
    .eq('is_active', true);
  if (productsError) throw productsError;
  const products: MatchableProduct[] = productRows ?? [];

  const index = await loadResolutionIndex();
  const now = new Date().toISOString();
  const archiveCutoff = Date.now() - ARCHIVE_STALE_DAYS * 24 * 3600 * 1000;
  const expiresAt = new Date(
    Date.now() + OBSERVATION_TTL_DAYS * 24 * 3600 * 1000
  ).toISOString();

  for (const source of sources) {
    try {
      const all = await fetchShopBreaks(source, index.teams);

      // Skip frozen archive boards unless explicitly asked for. A completed
      // break cannot change, so re-recording it nightly is pure write volume.
      const breaks = all.filter(b => {
        if (includeArchive || b.isLive) return true;
        const updated = b.updatedAt ? Date.parse(b.updatedAt) : NaN;
        if (Number.isFinite(updated) && updated >= archiveCutoff) return true;
        summary.breaksSkippedArchived++;
        return false;
      });

      summary.shopsProcessed++;
      summary.breaksSeen += breaks.length;

      const priorAsks = await loadPriorAsks(source.identifier, breaks.map(b => b.breakRef));

      for (const brk of breaks) {
        const match = matchBreakTitle(brk.title, products);
        if (match.productId) summary.matchedBreaks++;
        else summary.unmatchedBreaks++;

        // Keep the break visible to the existing coverage-gap surface. `price`
        // there is one spot price by contract, so we hand it the cheapest slot
        // — the comparable number, since that is what a shop advertises as
        // "From $X" — and the full vector lives in breaker_slot_asks.
        const prices = brk.slots.map(s => s.askPrice);
        const minAsk = prices.length > 0 ? Math.min(...prices) : null;
        const spotsLeft = brk.slots.filter(s => s.isAvailable === true).length;

        const { error: breakError } = await supabaseAdmin.from('upcoming_breaks').upsert(
          {
            source_id: source.id,
            kind: SHOPIFY_BREAKS_KIND,
            source_ref: brk.breakRef,
            title: brk.title,
            url: brk.url,
            sport: brk.sport,
            break_date_label: null,
            price: minAsk,
            spots_available: spotsLeft,
            breaker: source.label ?? source.identifier,
            configuration: brk.configuration,
            matched_product_id: match.productId,
            match_confidence: match.confidence,
            match_reason: match.reason,
            last_seen_at: now,
            disappeared_at: null,
            raw: asNullableJson(brk.raw),
          },
          { onConflict: 'kind,source_ref' }
        );
        if (breakError) throw breakError;

        // --- observations first, so the raw rows can reference them --------
        const pending: Array<{
          slot: SlotAsk;
          resolved: ResolvedSlot;
          observationId: string | null;
        }> = [];

        for (const slot of brk.slots) {
          summary.slotsSeen++;
          const resolved = resolveSlot(slot, index, match.productId);

          if (resolved.reason === null && resolved.resolvedTeam) summary.teamsResolved++;
          else if (resolved.reason === null && resolved.resolvedPlayerId) summary.playersResolved++;
          else summary.slotsUnresolved++;

          const key = `${brk.breakRef}::${slot.slotLabel}`;
          const prior = priorAsks.get(key);
          const attributable =
            match.productId !== null &&
            resolved.reason === null &&
            (resolved.resolvedTeam !== null || resolved.resolvedPlayerId !== null);

          if (!attributable) {
            pending.push({ slot, resolved, observationId: null });
            continue;
          }

          // Unchanged ask we already observed -> raw row only.
          if (prior && prior.observationId && prior.askPrice === slot.askPrice) {
            summary.observationsSkippedUnchanged++;
            pending.push({ slot, resolved, observationId: null });
            continue;
          }

          const isTeam = resolved.resolvedTeam !== null;
          const { data: inserted, error: obsError } = await supabaseAdmin
            .from('market_observations')
            .insert({
              observation_type: 'asking_price',
              scope_type: isTeam ? 'team' : 'player',
              scope_id: isTeam ? null : resolved.resolvedPlayerId,
              scope_team: isTeam ? resolved.resolvedTeam : null,
              product_id: match.productId,
              payload: {
                composition: brk.composition,
                source: 'shop_listing',
                source_type: deriveSourceType('shop_listing'),
                price_low: slot.askPrice,
                price_high: slot.askPrice,
                // The shop dimension no prior asking_price row carried. All
                // 573 legacy rows name a contributor and a vague channel
                // ("other" on 409 of them) but never which breaker.
                shop: source.identifier,
                break_ref: brk.breakRef,
                break_title: brk.title,
                slot_label: slot.slotLabel,
                is_available: slot.isAvailable,
              },
              source_pending_id: null,
              source_user_id: `breaker-asks:${source.identifier}`,
              source_narrative:
                `${brk.title} — ${slot.slotLabel} listed at $${slot.askPrice.toFixed(2)}`,
              // A published storefront price is near-certainty about the ASK,
              // which is not certainty about VALUE.
              confidence: 0.95,
              expires_at: expiresAt,
            })
            .select('id')
            .single();
          if (obsError) throw obsError;

          const observationId = (inserted as { id: string }).id;
          summary.observationsWritten++;

          // The price moved, so the previous observation is no longer the
          // market's position on this slot.
          if (prior?.observationId) {
            await supabaseAdmin
              .from('market_observations')
              .update({ superseded_at: now })
              .eq('id', prior.observationId)
              .is('superseded_at', null);
          }

          pending.push({ slot, resolved, observationId });
        }

        // --- raw asks ------------------------------------------------------
        const askRows = pending.map(({ slot, resolved, observationId }) => ({
          source_id: source.id,
          shop: source.identifier,
          break_ref: brk.breakRef,
          break_title: brk.title,
          break_url: brk.url,
          configuration: brk.configuration,
          sport: brk.sport,
          slot_type: slot.slotType,
          slot_label: slot.slotLabel,
          ask_price: slot.askPrice,
          is_available: slot.isAvailable,
          matched_product_id: match.productId,
          resolved_team: resolved.reason === null ? resolved.resolvedTeam : null,
          resolved_player_id: resolved.reason === null ? resolved.resolvedPlayerId : null,
          observation_id: observationId,
          observed_at: now,
        }));

        for (let i = 0; i < askRows.length; i += CHUNK) {
          const slice = askRows.slice(i, i + CHUNK);
          const { error } = await supabaseAdmin.from('breaker_slot_asks').insert(slice);
          if (error) throw error;
          summary.slotAskRowsWritten += slice.length;
        }
      }

      await supabaseAdmin
        .from('break_feed_sources')
        .update({ last_scraped_at: now, last_error: null })
        .eq('id', source.id);
    } catch (err) {
      // NOT `String(err)`. Supabase hands back a plain PostgrestError object,
      // not an Error, so String() yields the useless "[object Object]" — the
      // same class of bug as CLAUDE.md gotcha #13 on the admin buttons.
      const message = errText(err, 'breaker asks refresh failed');
      summary.errors.push({ shop: source.identifier, message });
      await supabaseAdmin
        .from('break_feed_sources')
        .update({ last_scraped_at: now, last_error: message.slice(0, 500) })
        .eq('id', source.id);
    }
  }

  return summary;
}
