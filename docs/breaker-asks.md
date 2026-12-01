# Breaker storefront asks

Automated per-slot asking prices, pulled from breakers' own Shopify catalogs
and projected into `market_observations` for Market Delta.

**This is market data, not catalog truth.** CardHedger remains the source of
truth for what a card is worth. This pipeline records what a breaker is
*asking* for a team or player slot — a different quantity, and frequently a
wrong one. The gap between the two is the product.

Shipped 2026-12-01.

---

## Why this exists

`market_observations.asking_price` had **573 rows, newest 2026-06-19, zero
unexpired** when this was built. The consumer side-by-side comparison on
`/break/[slug]` had therefore rendered empty in production for over five
months, and `/admin/market-delta` Section 2 read "sample too thin".

The cause was not a bug. Every asking-price row in the system arrived through
a human: an SME watching a stream and firing Discord `/break-price`. That
works and produces good data, but it stops the moment nobody is watching.

Break storefronts publish the same information continuously, for free, in
JSON.

### What "source" used to mean, and why it wasn't enough

All 573 legacy rows carry full provenance **for the human who reported them**:

| Field | Coverage |
|---|---|
| `source_pending_id` → the Discord `pending_insights` row | 573/573 |
| `source_user_id` → which contributor | 573/573 |
| `source_narrative` → their raw text | 573/573 |
| `payload.source` → *kind of place* (`other` 409, `stream_ask` 159, `social_post` 3, `ebay_listing` 2) | 573/573 |
| **which breaker / which break** | **0/573** |

So there was never a break-price source in the sense of *whose price this
was*. 409 of 573 rows say only `other`. Shop-sourced rows add
`payload.shop`, `payload.break_ref`, `payload.break_title` and
`payload.slot_label` to close that gap, and use a new channel value
`shop_listing` which the Discord parsers' allowlists deliberately exclude — an
LLM cannot claim a narrative capture came from a storefront.

## The shape of the source

```
GET /collections/{handle}/products.json?limit=250&page=N
GET /products.json?limit=250&page=N
```

One break is one product. **One slot is one variant.** A pick-your-team break
is 30 variants; a pick-your-player break can be 187.

Live Ballers Bank board on 2026-12-01 — 4 breaks / 277 slots:

| Break | Slots | Range | Board total |
|---|---|---|---|
| 2026 Topps Series 2 Jumbo case PYT | 30 teams | $14.99 – $436.99 | $3,135 |
| 2026 Under Wraps Autographed Bats PYT | 30 teams | $61.99 – $736.99 | $6,733 |
| 2026 Bowman Chrome Hobby case PYP | 164 players + 23 buckets | $8.99 – $514.99 | $8,905 |
| 2026-27 Topps Basketball Hobby case PYT | 30 teams | $66.99 – $456.99 | $4,763 |

The vector is the signal. A 29× spread between the Dodgers ($436.99) and the
Rockies ($14.99) inside a single break is the compression curve
([docs/plans/2026-08-14-market-compression-markup.md](plans/2026-08-14-market-compression-markup.md))
**measured** rather than assumed — per product, per breaker, for free.

### Three things the obvious implementation gets wrong

Each was found by measuring the live feeds, not by reading docs.

**1. You do not need the `.js` endpoint.** `/products.json` carries both
`price` and `available` on every variant, so a whole board costs 1–6 requests
regardless of size. What sends people to `.js` is that the **single-product**
`/products/{handle}.json` form returns `available: null` — a different
endpoint from the catalog `/products.json`. The first cut of this module made
one `.js` call per break; on Layton that would have been 888 requests instead
of 6.

**2. The price type differs by endpoint.** `/products.json` returns a decimal
**string** (`"629.00"`); `.js` returns integer **cents** (`62900`). Mixing
them up is a 100× error. `parseAskPrice` is the single parse site, rejects
anything that is not a plain decimal, and throws above $50,000 so a cents
payload cannot slip through silently.

**3. The Shopify option name is useless as a slot classifier.** Layton labels
all 888 of its boards with Shopify's default `Title`; TFF uses `SPOT`;
Mojobreak uses eleven different names. So slot type is decided by matching the
label against **our roster**. That has a second benefit: a merch product (82
Color/Size variants) can never be mistaken for a break, which a bare
variant-count threshold does ingest.

## Pipeline

```
break_feed_sources (kind='shopify_breaks')
        │  base_url + collection_handle
        v
  fetchShopBreaks()  ── looksLikeBreak() ── classifySlot() vs our roster
        │
        ├─> upcoming_breaks         (coverage-gap view, min ask as `price`)
        │
        ├─> breaker_slot_asks       (ALWAYS — append-only, matched or not)
        │
        └─> market_observations     (ONLY when matched + resolved + changed)
                 │
                 ├─> /admin/market-delta Section 2 math
                 └─> consumer side-by-side on /break/[slug]
```

Entry points:

- Nightly cron [`/api/cron/refresh-break-feed`](../app/api/cron/refresh-break-feed/route.ts) at 09:00 UTC, in its own try/catch beside the existing feed pull.
- Admin button on `/admin/market-delta` → [`/api/admin/refresh-breaker-asks`](../app/api/admin/refresh-breaker-asks/route.ts) (also accepts `Bearer CRON_SECRET`).
- [`scripts/verify-breaker-asks.ts`](../scripts/verify-breaker-asks.ts) — see below.

### Daily, not weekly

Break numbers moved 1055 → 1058 within a few days. A weekly pull would
silently miss most of what the market offered. Collection is daily; reporting
can be whatever cadence you want.

### Archived breaks are skipped

Shops fall into two archive policies, and the difference is load-bearing:

- **Ballers Bank, Mojobreak** unpublish completed breaks. You only ever see the live board, so **a missed night is permanently lost data**.
- **Layton** keeps them published — 851 fully sold-out breaks with every price intact. History is backfillable at any time.

A completed break cannot change, so re-recording Layton's archive nightly
would write ~25k unchangeable rows a night. `refreshBreakerAsks()` therefore
skips boards where every slot is claimed and nothing changed in
`ARCHIVE_STALE_DAYS`. Pass `includeArchive: true` for a deliberate one-off
backfill.

## Per-source configuration

The feed `kind` is the **protocol**, not the shop: `shopify_breaks`. Adding a
breaker is an INSERT, not a migration.

| Column | Meaning |
|---|---|
| `identifier` | shop slug, and what `breaker_slot_asks.shop` stores |
| `base_url` | origin to fetch from |
| `collection_handle` | the breaks collection, or **NULL** to walk the whole catalog |

`collection_handle` is nullable because the two verified shops expose their
boards differently — Ballers Bank curates a `breaks` collection; Layton has no
breaks collection at all, so its 888 boards are only reachable by paginating
`/products.json`.

### Registered sources

| Shop | Collection | Active | Note |
|---|---|---|---|
| `ballers_bank` | `breaks` | yes | live board only |
| `layton` | *(whole catalog)* | **no** | archive retains prices |

Layton is seeded **inactive** on purpose. Registering a source is
configuration; switching one on changes what the nightly cron does, and Layton
alone would contribute 2,954 priced slots across 7 of our 11 active products —
enough to dominate the delta aggregates by row count before the shop-level
weighting question is settled (see Open).

### Adding another shop

The qualification screen is two requests:

```bash
curl -s "https://DOMAIN/collections.json?limit=250"                   # Shopify?
curl -s "https://DOMAIN/products.json?limit=250" | jq '.products[0].variants|length'
```

A site qualifies only if it returns **one variant per team or player, each
with its own price**. Shopify alone is not enough — a store selling sealed
boxes and singles has no slot vector. WooCommerce stores answer
`/wp-json/wc/store/products?per_page=1` and report `x-wp-total`; Cardsmiths
Breaks fails this screen with a 13-product catalog of t-shirts and shipping
SKUs and sells slots in a members-only app, so it is not a usable source.

Rejected during the 34-domain sweep: 8 Shopify shops with no slot vectors
(including one whose only multi-variant products are hoodies), 3 behind
Cloudflare, 4 on other platforms, 16 dead domains.

## Two destinations, deliberately

### `breaker_slot_asks` — always written

Append-only, one row per slot per pull. Written **whether or not the break
matches a product we carry.**

That matters: zero of the four live Ballers Bank breaks matched an active
product when this shipped. A match-gated table would have been empty and the
source would have looked broken, when it was in fact reporting correctly that
**our catalog is a release cycle behind the market**.

Unmatched asks are still readable market structure. The repeat rows per pull
are the per-slot sell-through curve — which team got claimed first, at what
price — the same reasoning behind `upcoming_break_snapshots`.

### `market_observations` — change-gated

Only written when the break matched a product **and** the slot resolved. Then:

- `observation_type: 'asking_price'`, `scope_type: 'team' | 'player'`
- `payload.source: 'shop_listing'` → `source_type: 'competitor_listing'`
- `confidence: 0.95` — a published price is near-certainty about the **ask**, not about value
- 14-day TTL, matching a Discord `/break-price` capture

**Repeats are suppressed.** An unchanged ask writes a raw row but no new
observation; a changed ask supersedes its predecessor. Without this, 30
identical Dodgers rows a night would weight one long-lived break 30× in the
delta stats — a measurement bug dressed up as data.

## Resolution is exact-match only

- **Teams** — shops write team names the way `players.team` does. Verified across our full baseball and basketball vocabulary: every MLB label and 29 of 30 NBA labels matched exactly.
- **Players** — 103 of 186 pick-your-player labels match `players.name` exactly, with no nickname handling.

The one divergence found was **`LA Clippers`** vs our `Los Angeles Clippers`,
handled by an explicit `TEAM_ALIASES` table — the same greppable-exceptions
pattern as `TITLE_ALIASES` in `lib/break-feed-match.ts`. Add an entry only
after seeing the label in a real feed.

A fuzzy matcher would buy a few more rows and risk attributing a $515 ask to
the wrong player. An unresolved ask is still useful market structure; a
**misattributed** one is a lie the delta math then averages. So:

| Case | Behaviour |
|---|---|
| `All Other Players`, `All Non-MLB Cards`, `ALL PAPER BASE CARDS` | `other`, never resolved |
| `NYY - Aaron Judge & All Others` | multi-entity → `other` |
| `Albert Pujols / Rogers Hornsby` | multi-entity → `other` |
| `XL`, `Default Title` | merch → `other` |
| Name matches two different players | unresolved, reason recorded |
| Name exists but not on the matched product's roster | unresolved — that is how you price a 2026 slot off a 2024 roster entry |

Resolution stores **our** canonical team spelling, not the shop's, so
`scope_team` always joins against `players.team`.

## Verification

```bash
npx tsx scripts/verify-breaker-asks.ts
npx tsx scripts/verify-breaker-asks.ts --base-url https://laytonsportscards.com --collection ''
npx tsx scripts/verify-breaker-asks.ts --write
```

The default path is **read-only and needs no database** — it inlines a team
vocabulary so the fetch → classify → break-detection half, the part most
likely to break when a shop changes its theme, is provable without Supabase
credentials. Only `--write` touches the DB, and the flag gates the writing
call inside the script rather than relying on a stubbed client.

One ordering trap, documented in the script: env must be loaded **before**
importing `lib/breaker-asks`, because it imports `lib/supabase`, which builds
its client at module scope and throws `supabaseUrl is required` if the vars
are absent. It only needs them *present*, not reachable.

## What this does NOT touch

`asking_price` observations are read in exactly two places:

1. [lib/break-page-data.ts](../lib/break-page-data.ts) — the consumer side-by-side panel (display)
2. [lib/observation-context.ts](../lib/observation-context.ts) — AI verdict narrative, behind `verdict_observation_context_enabled` (**currently off**)

`lib/engine.ts` never reads them. Nothing in this pipeline reaches EV,
`pricing_cache`, or a slot price. Keep it that way — if a future slice wants
these numbers to move pricing, that is a deliberate decision with its own
flag, not a side effect of an ingest.

## Operational notes

- `robots.txt` on both verified shops allows `/products/` and `/collections/`; the only `.json` path blocked is `/cart.js`.
- Requests send a generic `User-Agent` and never identify the user or project.
- No rate limiting observed across ~70 requests to 34 domains; `products.json` is served `no-cache`, so there is no CDN staleness to design around.
- `products_count` on `/collections.json` is **stale and lies** — one shop claims 8,261 products on a collection that returns 1. Pagination stops on an empty or short page rather than trusting a declared total.
- Breaks are fetched serially per shop; `MAX_PAGES` caps a misconfigured source at 12 pages.

## Open

- **Shop-level weighting.** Each (shop, slot) becomes its own observation, which is legitimate — four shops listing the Dodgers really is four competitor listings. But row counts then drive the aggregates: one PYP board contributes 187 observations against another shop's 30. Fix on the read side (aggregate to shop level before averaging, or weight per shop); do not fix it by collapsing to a consensus at write time, which would delete the inter-breaker variance that is the entire signal.
- **`matchBreakTitle` matches a sub-line to its base product.** 14 `2026 Topps Chrome Baseball Logofractor Edition` boards matched base `2026 Topps Chrome Baseball`. The intruder check only guards tokens *inside* the matched span, so `Topps Chrome **Black** Football` is correctly rejected while a trailing `Logofractor Edition` slips through. **Pre-existing and affects the Steel City feed too.** Fix before any Layton backfill.
- **The projection stays dry until catalog coverage catches up.** The pipe works; it writes zero observations while zero breaks match. Onboarding `2026 Bowman Chrome Baseball` would light up 103 player slots immediately.
- Per-slot Δ vs model is not rendered yet for matched breaks.
- Realized sale prices are still uncaptured. `is_available` flipping false is the closest proxy: it says a slot cleared at that ask. Layton's 851 fully-sold archive boards are the richest available source of that signal.
