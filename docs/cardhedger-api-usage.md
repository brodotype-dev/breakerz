# CardHedger API — How BreakIQ uses it

Reference for the CH team to review what we're calling, when, and why. Organized by use case (not by endpoint) so it's easy to spot whether we're using the right tool for each job. Every endpoint we touch is inventoried in the table at the end.

*Last updated: 2026-05-15. Prepared for River following the 2026-05-15 product call.*

**Notation:** all `post()` calls use header `X-API-Key: <key>` and JSON bodies. Sample shapes show only the fields we read — endpoints may return more we ignore. Wrapper source: [lib/cardhedger.ts](../lib/cardhedger.ts) and [lib/cardhedger-catalog.ts](../lib/cardhedger-catalog.ts).

---

## Use Case 1 — Nightly pricing refresh (highest-volume caller)

**What we're doing:** For every variant of every active product, fetch current Raw / PSA 9 / PSA 10 prices and store them in our `pricing_cache` table. Drives the consumer-facing slot prices on `/break/[slug]`.

**Endpoint:** `POST /v1/cards/batch-price-estimate`

**Why this one:** Per-card EV across three grades, batched up to 100 cards per call. We hit it three times per chunk (one call per grade) instead of relying on the endpoint to echo grade per card.

**Request shape (we send):**
```jsonc
{
  "items": [
    { "card_id": "abc123", "grade": "Raw" },
    { "card_id": "abc124", "grade": "Raw" },
    // ...up to 100 items, all the same grade per call
  ]
}
```

**Response shape (we read):**
```jsonc
{
  "results": [
    {
      "card_id": "abc123",
      "price": 12.5,
      "price_low": 8.0,
      "price_high": 18.0,
      "confidence": 0.74     // 0..1, surfaced to users as Strong/Solid/Stale/Cold chips
    }
  ]
}
```

**Volume:** A single product can have 5–12k unique `card_id`s. Per cron firing we fire 3 grades × ~50–120 chunks of 100 per large product. Concurrency capped at 4 chunks in flight × 3 grades = 12 concurrent CH requests. Anything more and we observed widespread chunk timeouts on Donruss Optic, Pristine, Topps Finest (~5–12k cards each).

**Caching layer we built on top:** Results are persisted into our own `ch_price_cache` table keyed by `cardhedger_card_id` with a 24h TTL. Subsequent cron firings only re-fetch stale/never-seen card_ids. This buys partial-progress recovery — if a 270s Vercel invocation times out mid-product, the next firing picks up where we left off.

**Where this fires:**
- [lib/pricing-refresh.ts:268](../lib/pricing-refresh.ts) (`runChunk()` → three parallel `batchPriceEstimate` calls)
- Triggered by:
  - `/api/cron/refresh-pricing` (5 staggered firings, 4–6:30 AM UTC, picks stalest products first)
  - `/api/admin/refresh-product-pricing` (admin "Refresh Pricing" button)

**Known issues we'd love CH input on:**
- Tail-latency variance on PSA 9 specifically — Promise.allSettled because a slow PSA 9 chunk would previously wipe the other two grades' results
- Are we right to fire one grade per call, or does CH have a way to echo the grade per result so we could ask for mixed grades in a single batch?

---

## Use Case 2 — Pre-loaded set catalog (matching v2)

**What we're doing:** Before matching variants for a product, we pull the entire CH catalog for the product's set name into our own `ch_set_cache` table. Matching then happens locally against the cached catalog (exact-variant → synonym → number-only → card-code → Claude). No live CH calls during the matching loop itself.

**Endpoint chain:**
1. `POST /v1/cards/set-search` — find the canonical CH set name
2. `POST /v1/cards/card-search` — paginate every card in that set

**Set-search request (we send):**
```jsonc
{
  "search": "2025 Topps Chrome",
  "category": "Baseball",
  "page_size": 20
}
```

**Set-search response (we read):**
```jsonc
{
  "sets": [
    {
      "id": "...",
      "name": "2025 Topps Chrome Baseball",   // <- canonical name we store in products.ch_set_name
      "year": "2025",
      "category": "Baseball",
      "30 Day Sales": 12483
    }
  ]
}
```

**Card-search request (we send) — paginated:**
```jsonc
{
  "set": "2025 Topps Chrome Baseball",   // must match canonical name EXACTLY
  "page": 1,
  "page_size": 100
}
```

**Card-search response (we read):**
```jsonc
{
  "count": 4287,
  "pages": 43,
  "cards": [
    {
      "card_id": "...",
      "player": "Roman Anthony",
      "set": "2025 Topps Chrome Baseball",
      "number": "BCP-153",
      "variant": "Base",
      "category": "Baseball",
      "rookie": true
    }
  ]
}
```

**Volume:** ~280–560 pages × 100 cards for our largest sets (Topps Chrome Basketball ~28k, Topps Baseball ~56k). 4-way page concurrency, 30s per-page timeout. One refresh per active product per day (3 AM UTC cron) + on-demand admin button.

**Where this fires:**
- [lib/cardhedger-catalog.ts:126](../lib/cardhedger-catalog.ts) (`refreshSetCatalog()`)
- Triggered by:
  - `/api/cron/refresh-ch-catalogs` (3 AM UTC)
  - `/api/admin/refresh-ch-catalog` (admin "Refresh CH Catalog" button)

**Known issues we'd love CH input on:**
- **Set-filter fall-through.** A set name that doesn't match exactly silently returns the full ~2.9M-card corpus. We added a hard 1000-page refuse-and-throw threshold to catch this, but a stricter "unknown set name" error from CH would be safer than the silent fall-through. (Filed as Q in our cardhedger-questions.md.)
- **Catalog vs. variant-row mismatch.** When we ran the Topps Series 2 example on the 2026-05-15 call, the catalog row count was meaningfully higher than the variant rows we materialized post-match. Real numbers below.

### Real numbers — match rates + catalog gaps (production, 2026-05-15)

Every active `live` product, sorted by total variant count.

| Product | CH set name | Variants | Matched | Match % | Catalog rows | Δ (catalog − matched) |
|---|---|---:|---:|---:|---:|---:|
| 2025 Panini Prizm Football | 2025 Panini Prizm Football | 30,964 | 30,964 | 100.0% | 33,259 | **+2,295** |
| 2025-26 Topps Chrome Basketball | 2025 Topps Chrome Basketball | 29,936 | 29,936 | 100.0% | 29,936 | 0 |
| Topps Series 2 Baseball | 2025 Topps Baseball *(shared)* | 26,980 | 26,980 | 100.0% | 52,000 | **+25,020** |
| Topps Series 1 Baseball | 2025 Topps Baseball *(shared)* | 26,926 | 26,926 | 100.0% | 52,000 | **+25,074** |
| 2025 Panini Donruss Football | 2025 Panini Donruss Football | 18,502 | 11,837 | **64.0%** | 8,640 | **−3,197** |
| 2024 Panini Donruss Optic | 2024 Donruss Optic Football | 12,806 | 12,806 | 100.0% | 13,038 | +232 |
| 2025-26 Topps Finest Basketball | 2025 Topps Finest Basketball | 12,097 | 12,097 | 100.0% | 11,500 | −597 |
| 2025 Topps Pristine Baseball | 2025 Topps Pristine Baseball | 7,260 | 7,260 | 100.0% | 9,282 | **+2,022** |
| 2025-26 Topps 3 Basketball | 2025 Topps Three Basketball | 6,599 | 6,599 | 100.0% | 6,599 | 0 |
| 2025-26 Topps Chrome Basketball Midnight | 2025 Topps Midnight Basketball | 6,152 | 6,152 | 100.0% | 6,152 | 0 |
| 2025 Bowman's Best Baseball | 2025 Bowman's Best Baseball | 5,851 | 5,851 | 100.0% | 5,851 | 0 |
| 2025 Bowman Chrome Baseball | 2025 Bowman Chrome Baseball | 4,837 | 4,837 | 100.0% | 4,837 | 0 |
| 2025-26 Topps Cosmic Chrome Basketball | 2025 Topps Cosmic Chrome Basketball | 3,687 | 3,686 | 100.0% | 5,962 | **+2,276** |
| 2025-26 Topps Chrome Sapphire Basketball | 2025 Topps Chrome Sapphire Basketball | 3,206 | 3,206 | 100.0% | 3,206 | 0 |
| 2025-26 Bowman Basketball | 2025 Bowman Basketball | 2,667 | 2,667 | 100.0% | 3,117 | +450 |

Three concrete problem patterns surface from this table:

1. **Topps Series 1 + Series 2 share one CH set name** (`2025 Topps Baseball`). The 52K-row catalog covers *both* product releases plus Update. Our checklist-scope filter materializes ~27K variants per product, but ~25K catalog rows per product end up in a "did we under-match or is this CH's wider corpus we just don't import?" zone. **The Series 2 PSA-only-from-Raw question on the 2026-05-15 call most likely lives in this gap.** Open ask from `docs/cardhedger-questions.md` Q14: can CH split `Topps Baseball Series 1 / Series 2 / Update` into three distinct set names?
2. **2025 Panini Donruss Football catalog is smaller than our matched variant count** (8,640 catalog rows vs. 11,837 matched). That means 3,197 of our `cardhedger_card_id` references point to cards no longer in (or never in) the catalog. Either the catalog needs a backfill, or our matcher placed bad IDs on rows during import and the catalog refresh never caught up.
3. **2025 Panini Donruss Football is the only sub-100% match-rate product at 64%.** 6,665 of 18,502 variants have no `cardhedger_card_id` at all. We suspect this is parser/matcher fragility on the Master Checklist format — actively investigating on our side, but if CH has a "what's the canonical card list for this set" sanity check we could run against, it would help us confirm.

The +2K / +2,295 gaps on Panini Prizm, Pristine, Cosmic Chrome are smaller but in the same shape — catalog has rows our checklist scope filtered out. May be legitimate (catalog includes inserts/extras not on the manufacturer checklist) or may indicate our scope filter is too tight. River — would love your read on which.

---

## Use Case 3 — Per-card EV refresh (legacy / fallback path)

**What we're doing:** When a player-product has a known `cardhedger_card_id` but isn't covered by the batch refresh (rare), we fetch its full grade panel and recent comps and compute EV inline.

**Endpoints:**
- `POST /v1/cards/all-prices-by-card`
- `POST /v1/cards/comps` (with `include_raw_prices: true` — undocumented requirement)

**all-prices-by-card request:**
```jsonc
{ "card_id": "abc123" }
```

**all-prices-by-card response (we read):**
```jsonc
{
  "prices": [
    { "grade": "Raw",    "price": "12.50" },
    { "grade": "PSA 9",  "price": "47.00" },
    { "grade": "PSA 10", "price": "118.00" }
  ]
}
```

**comps request:**
```jsonc
{
  "card_id": "abc123",
  "grade": "Raw",
  "count": 10,
  "include_raw_prices": true
}
```

**comps response (we read — flattened from `raw_prices`):**
```jsonc
{
  "comp_price": 12.5,
  "high": 18,
  "low": 8,
  "count_used": 10,
  "raw_prices": [
    { "price": 12.5, "sale_date": "2026-05-12", "price_source": "ebay", "grade": "Raw" }
  ]
}
```

**Where this fires:**
- [lib/cardhedger.ts:706](../lib/cardhedger.ts) (`computeLiveEV()`)
- [lib/analysis.ts:152](../lib/analysis.ts) — break-analysis fallback for non-cached variants
- [lib/pricing-refresh.ts:602](../lib/pricing-refresh.ts) — non-hydrated tier inside the refresh pipeline

**Known issues we'd love CH input on:**
- We learned the hard way that `getComps` returns nothing list-shaped without `include_raw_prices: true` — the helper had been typed as `{ comps: [...] }` and silently returned `[]` for months. If there's a documented canonical request shape, we'd love to follow it.
- The `days` parameter on `/v1/cards/comps` doesn't seem to be honored — sale dates come back further back than what we ask for. Intentional?

---

## Use Case 4 — Live break analysis (single-player fallback)

**What we're doing:** When a user runs `/analysis` and we hit a player_product that has no cached EV and no `cardhedger_card_id`, we do a free-text search and grab the top card's price panel.

**Endpoint:** `POST /v1/cards/card-search` (single-query form, no `set` filter)

**Request:**
```jsonc
{ "search": "Roman Anthony 2025 Topps Chrome", "sport": "baseball" }
```

**Response (same shape as Use Case 2 card-search).** We take the first card's `prices[]` and run our `evFromPrices()` heuristic over it (PSA 9 → evMid preferred, Raw → evLow, PSA 10 → evHigh; multiplier fallbacks of 0.35× / 2.5× only as last resort).

**Where this fires:**
- [lib/cardhedger.ts:692](../lib/cardhedger.ts) (`searchAndComputeEV()`)
- [lib/pricing-refresh.ts:597](../lib/pricing-refresh.ts) — Level 2 non-hydrated path

**Volume:** Low. Most refreshes hit the hydrated batch path.

---

## Use Case 5 — Variant matching during product import (Claude-assisted)

**What we're doing:** When importing a checklist (Topps PDF / Bowman XLSX / Panini Master Checklist), each (player × parallel) row needs to resolve to a `cardhedger_card_id`. We use Claude Haiku to semantic-match against in-set candidates pulled from `ch_set_cache`.

**Endpoint:** none for matching itself — all candidates come from our local `ch_set_cache`. CH is hit only by the catalog refresh (Use Case 2).

**Flow:**
1. Local matcher tries: exact-variant → synonym → number-only → card-code (all O(1) against `ch_set_cache`)
2. If no match: ship top in-set candidates to Claude Haiku, ask which one is the right variant
3. Claude returns `{ card_id, confidence }` or `{ card_id: null }`

**Where this fires:**
- [lib/cardhedger.ts:572](../lib/cardhedger.ts) (`claudeCardMatchFromCandidates()`)
- [/api/admin/match-cardhedger](../app/api/admin/match-cardhedger/route.ts)

**Match-tier persistence:** every variant row stores `match_tier` (`exact-variant | synonym | number-only | card-code | claude | no-match`) so we can debug accuracy per-product.

---

## Use Case 6 — Slab Analysis (consumer cert lookup)

**What we're doing:** Consumer pastes a PSA/BGS/SGC cert number (or uploads a slab image we OCR via Claude). We look up the card identity + price history.

**Endpoints:**
- `POST /v1/cards/prices-by-cert` (cert lookup)
- `POST /v1/cards/card-search` (fallback when cert is missing)
- `POST /v1/cards/all-prices-by-card` (cross-grade prices)
- `POST /v1/cards/comps` (recent sales comps)

**prices-by-cert request:**
```jsonc
{ "cert": "84329156" }
```

**prices-by-cert response (we read):**
```jsonc
{
  "cert_info": { "grader": "PSA", "cert": "84329156", "grade": "10", "description": "..." },
  "card": { "card_id": "...", "player": "...", "set": "...", "variant": "...", "image": "...", "category": "..." },
  "prices": [
    { "closing_date": "2026-05-01", "Grade": "PSA 10", "card_id": "...", "price": "118.00" }
  ]
}
```

**Where this fires:**
- [app/api/card-lookup/route.ts](../app/api/card-lookup/route.ts)

---

## Use Case 7 — Pre-release player snapshots (90-day per-player rollups)

**What we're doing:** For products in `pre_release` lifecycle (no sales data yet), the consumer break page shows "what is each player's stuff currently doing across CH" as proxy intel. Three parallel `90day-prices-by-grade` calls per player (Raw / PSA 9 / PSA 10), sales-weighted aggregate.

**Endpoint:** `POST /v1/cards/90day-prices-by-grade`

**Request (one per grade):**
```jsonc
{
  "search": "Ethan Holliday",
  "grade": "Raw",
  "category": "Baseball",
  "page_size": 100
}
```

**Response (we read):**
```jsonc
{
  "cards": [
    {
      "card_id": "...",
      "price": "8.50",
      "90_day_sales": 47,
      "grade": "Raw"
    }
  ]
}
```

**Volume:** ~50–150 players per pre-release product × 3 grades = 150–450 CH calls per pre-release snapshot refresh. Throttled at the application layer.

**Where this fires:**
- [app/api/pre-release/player-snapshots/route.ts](../app/api/pre-release/player-snapshots/route.ts)
- [lib/cardhedger.ts:358](../lib/cardhedger.ts) (`getPlayer90DayStats()`)

---

## Use Case 8 — Top Movers (nightly cron for B-score)

**What we're doing:** Pull the top-100 weekly gainers across all categories, use the names to bump `players.buzz_score` for matching players. Feeds into our composite "BreakIQ score."

**Endpoint:** `GET /v1/cards/top-movers?count=100&category=Baseball` (one call per category)

**Response (we read):**
```jsonc
{
  "cards": [
    {
      "card_id": "...",
      "player": "...",
      "set": "...",
      "variant": "...",
      "category": "Baseball",
      "rookie": true,
      "gain": 1.99,
      "7 Day Sales": 12,
      "30 Day Sales": 34,
      "prices": [{ "grade": "Raw", "price": "12.50" }]
    }
  ],
  "total_count": 1842,
  "filtered_count": 100,
  "gain_threshold": 1.05
}
```

**Where this fires:**
- [app/api/cron/update-scores/route.ts](../app/api/cron/update-scores/route.ts)

**Open question for CH:** is there a way to filter Top Movers by set or product? Currently we get cross-product noise and have to dedupe against our active products.

---

## Use Case 9 — Player profile + comps panel (consumer drawer / API)

**This is the use case that feels most broken in production today** — flagging up front because it's where we'd most appreciate a direct read.

**What we're doing:** When a user opens the player detail drawer or hits the player profile API, we fetch recent sales comps across Raw / PSA 9 / PSA 10 for the base variant. Used for "recent sales" tabs and for the per-grade columns in the variants table.

**Endpoint:** `POST /v1/cards/comps` (3 parallel calls — one per grade)

**Request (one per grade):**
```jsonc
{
  "card_id": "abc123",
  "grade": "PSA 9",            // also fires for "Raw" and "PSA 10"
  "count": 10,
  "include_raw_prices": true
}
```

**Production observation: PSA 9 + PSA 10 are almost always empty.** Across the whole catalog, the Raw call returns sales data for the majority of cards we ask about; the PSA 9 + PSA 10 calls almost always come back with `raw_prices: []` or `null`. The Jung Hoo Lee drawer in the screenshot we showed on the call is representative — every variant row except a couple of Raw cells reads `—`. This pattern is *not* concentrated on one product or one player; it's everywhere.

Three hypotheses, ranked by how much we'd like CH to weigh in:

1. **Wrong request shape.** Maybe `grade: "PSA 9"` is the wrong literal — does CH expect `"PSA-9"`, `"9"`, `"psa9"`, or something else when filtering comps by grade? Our Raw call works, so something about Raw is unambiguous and PSA 9 isn't.
2. **Wrong endpoint for this question.** Maybe `/v1/cards/comps` is canonical-comps-only and graded comps live at a separate endpoint we haven't found (`graded-comps`, `prices-by-card-grade`, etc.).
3. **Genuinely sparse data.** PSA 9 / PSA 10 closed sales really are this thin for most cards in the 90-day window. If this is the reality, no API change fixes it — we'd want to know so we stop blaming ourselves.

If it's (1) or (2), this is the highest-leverage single fix we could ship — every consumer drawer in production today is hobbled by it.

**Where this fires:**
- [app/api/player-profile/route.ts:207](../app/api/player-profile/route.ts)
- [app/api/player-comps/route.ts:104](../app/api/player-comps/route.ts)

---

## Use Case 10 — Per-card price-by-day time series (WRAPPER EXISTS, NO CALLERS YET)

**Endpoint:** `POST /v1/cards/prices-by-card`

**Why it's listed despite zero callers:** This is the endpoint we'd consume for the parked "variant trajectory" feature (`docs/plans/2026-05-15-player-trajectory-synthesis.md`). Including it here so the inventory is complete and so River can flag if we're calling the wrong endpoint name.

**Wrapper request (what we'd send):**
```jsonc
{ "card_id": "abc123", "days": 90 }
```

**Wrapper response shape we expect:**
```jsonc
{
  "prices": [
    { "date": "2026-05-10", "price": 12.50, "grade": "Raw" }
  ]
}
```

**Open question for CH:** does this endpoint exist and return this shape? The wrapper was scaffolded long before we had a use case for it. Before we ship the trajectory feature, we want CH to confirm the contract.

---

## Endpoint inventory (every CH endpoint we touch)

| Endpoint | Method | Wrapper | Primary use case | Volume |
|---|---|---|---|---|
| `/v1/cards/top-movers` | GET | `getTopMovers` | Use Case 8 — nightly B-score bump | 1/day per category |
| `/v1/cards/set-search` | POST | `searchSets` / `findCanonicalSet` | Use Case 2 — admin "Find on CH" widget + catalog refresh prep | Low (admin-triggered) |
| `/v1/cards/card-search` | POST | `searchCards` / `getCardsBySet` / `cardMatch` | Use Cases 2, 4, 6 — catalog pagination, live single-player search, slab fallback | High (catalog refresh) |
| `/v1/cards/prices-by-cert` | POST | `pricesByCert` | Use Case 6 — slab cert lookup | Consumer-driven |
| `/v1/cards/all-prices-by-card` | POST | `getAllPrices` | Use Case 3 — per-card grade panel | Fallback path |
| `/v1/cards/comps` | POST | `getComps` | Use Cases 3, 6, 9 — recent sales comps | Per-card, on-demand |
| `/v1/cards/90day-prices-by-grade` | POST | `get90DayPrices` / `getPlayer90DayStats` | Use Case 7 — pre-release proxy intel; refresh fallback rung | Per-player, throttled |
| `/v1/cards/prices-by-card` | POST | `getPricesByDay` | Use Case 10 — **wrapper only, no callers yet** | — |
| `/v1/cards/batch-price-estimate` | POST | `batchPriceEstimate` | Use Case 1 — nightly pricing refresh (heaviest hitter) | Very high |

---

## Nightly refresh architecture — does this make sense?

How the overnight pricing refresh actually runs today, end-to-end. Including this because we'd like a direct read from CH on whether there's a more efficient overnight pattern we should be using instead.

### Current architecture (built around Vercel's 300s function ceiling)

1. **Five staggered cron firings** between 4:00 AM and 6:30 AM UTC. Each firing is a separate Vercel invocation — we can't run one long job because Vercel kills serverless functions at 300s.
2. **Per-firing logic:** query our `pricing_cache` table for products whose latest `fetched_at` is null or older than 22h. Pick the stalest one. Fan out one HTTP POST per active product to `/api/admin/refresh-product-pricing`, each on its own Vercel invocation (also 300s budget).
3. **Per-product worker:** load every `cardhedger_card_id` for the product's variants. Filter out card_ids already covered by our `ch_price_cache` table (24h TTL, written during the refresh — partial-progress recovery layer). For the remaining stale card_ids, chunk into batches of 100.
4. **Per chunk:** fire three parallel `POST /v1/cards/batch-price-estimate` calls (Raw / PSA 9 / PSA 10). Persist results to `ch_price_cache` immediately so the next firing doesn't redo this work. Aggregate into per-variant EV and write to `pricing_cache`.
5. **Concurrency cap:** 4 chunks in flight per product × 3 grades = 12 concurrent CH requests per product worker.
6. **Hard deadline:** AbortController fires at 240s to keep us inside Vercel's 300s kill. Anything not finished by then gets picked up by the next firing's stale-first selection.

A full refresh of all active products this way takes ~3–5 cron firings to drain on a normal day, ~6+ when CH tail latencies stack up or new sets come online.

### Volume on a normal day

- 15 active live products → ~140,000 unique `cardhedger_card_id`s
- ~1,400 chunks × 3 grades = ~4,200 `batch-price-estimate` calls per full drain
- Most days only ~30–50% of card_ids actually re-fetch (the rest are still inside the 24h cache window)
- So in practice: ~1,500–2,000 CH batch calls per overnight refresh

### What we'd like CH to weigh in on

The whole design is shaped by polling. *We* ask CH every 24h whether anything changed for every card we care about. Most prices probably didn't move on any given day — but we don't know which ones, so we re-ask everything.

Three architectural alternatives we'd love your read on:

1. **Push / webhook on price change.** Best fit if CH already knows when a card's price aggregate changes. We subscribe to (card_id list, grade list) and get a callback when something moves. Eliminates polling entirely; we only pull when something actually changed.
2. **`since-timestamp` incremental endpoint.** "Give me every card_id whose Raw/PSA 9/PSA 10 price changed since 2026-05-14T08:00:00Z." We'd hit it once per firing instead of fanning out 1,500+ batch calls. Doesn't require CH infra changes beyond an indexed change-log table.
3. **Bulk daily flat-file dump per set.** "Here's the current Raw/PSA 9/PSA 10 price for every card in `2025 Topps Chrome Basketball` as of midnight UTC, as a single CSV/JSON download." We'd diff against `ch_price_cache` and only update what changed. Eliminates the per-chunk fan-out architecture entirely.

Even partial movement on any of these would let us collapse the 5-firing dance into something far simpler. Especially relevant as we add more products — at current shape, every new active product adds ~10K card_ids and another product-worker invocation, and we're already crowding the 300s budget on the biggest sets (Donruss Optic, Pristine, Topps Finest) on most days.

The mitigation we've built on our side (24h `ch_price_cache` + partial-progress writes so timeouts don't lose work) is doing what it can, but it's a workaround for fundamentally over-fetching. We're polling 1,500+ times to discover what changed when CH presumably knows already.

---

## Where we're least sure we're doing the right thing

Five things, ranked by impact:

1. **Graded comps coming back empty (Use Case 9).** PSA 9 + PSA 10 calls to `/v1/cards/comps` almost always return `raw_prices: []`. This is the single most visible production issue — every consumer drawer is hobbled by it. Wrong grade literal? Wrong endpoint? Genuinely sparse data? We need a direct read.
2. **Overnight refresh architecture (section above).** We're polling ~1,500–2,000 batch calls a night to discover what changed. Is there a push, since-timestamp, or daily-dump path that would replace this?
3. **Catalog vs. variant-row mismatch (Use Case 2).** Topps Series 1 + Series 2 share `2025 Topps Baseball` — 52K catalog rows per shared name, ~25K orphan rows per product after our scope filter. Panini Donruss Football catalog (8,640) is *smaller* than our matched variant count (11,837) — 3,197 of our IDs point at missing catalog rows.
4. **Pricing refresh shape (Use Case 1).** Three serial `batch-price-estimate` calls per 100-card chunk (one per grade) costs 3× the round-trips. Is there a multi-grade batch shape we missed?
5. **`/v1/cards/prices-by-card` contract (Use Case 10).** Confirm endpoint name + response shape before we build the trajectory feature on top of it.

Open follow-up threads from the 2026-05-15 call are tracked separately in [docs/cardhedger-questions.md](./cardhedger-questions.md).
