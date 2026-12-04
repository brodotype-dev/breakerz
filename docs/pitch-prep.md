# BreakIQ — Pitch Prep

A walkthrough of what BreakIQ does today, who it's for, and how the pricing engine actually works under the hood.

---

## The one-line

**Stop overpaying breakers.** Live breakers price slots by copying each other. The market gets it wrong by hundreds or thousands of dollars per slot. BreakIQ catches both — overcharges and steals — in real time, before you claim the slot.

Backed by a multi-source pricing model (CardHedger sales data + objective prospect rankings + Discord-attributed expert observations) that no breaker, calculator, or platform can replicate.

---

## Features

### Consumer-facing

**Break analysis page (`/break/[slug]`)**
- *What it is:* A page per product (e.g. 2026 Bowman Baseball) showing every team and standalone player slot at fair value, with break-format counters (hobby / Best / jumbo) and a "Run the check" verdict next to the ask price.
- *Why:* The moment of decision. Users are about to claim a slot on Whatnot, Fanatics Live, or wherever — they need our number side-by-side with the breaker's ask.
- *Who:* Buyers comparing breaker asks to fair value before claiming.
- *Can do:* Configure a custom format mix, see per-team slot prices, get a BUY / WATCH / PASS verdict on a bundled ask, see observed asks from other breakers ("vs. herd" chip).

**Deal checker (`/analysis`)**
- *What it is:* The standalone cross-product deal checker. Pick a product, configure case mix, select teams + standalone players, enter an ask price, get a verdict.
- *Why:* Same engine as the break page but un-coupled from a specific product slug — for users researching deals they saw on social, in DMs, or anywhere off-platform.
- *Who:* Buyers vetting an ask they saw outside our product roster.
- *Can do:* Stress-test asks across format mixes, swap teams, see per-player drivers.

**Slab Analysis (`/card-lookup`)**
- *What it is:* Upload a PSA cert image or paste a cert number. We pull the grade + pop from PSA, get comps + pricing from CardHedger, and show a max-bid calculator.
- *Why:* Same "is this priced right?" problem for single graded cards, not just slots.
- *Who:* Buyers vetting individual slabs on eBay, Whatnot, or in DMs.
- *Can do:* Verify the cert, see pop, see live comps, get a max-bid number.

**My Breaks**
- *What it is:* Personal log of every break a user buys. Captures the analysis snapshot at the moment of purchase, the actual ask paid, platform, outcome rating (Win / Mediocre / Bust), and feedback on whether our take was helpful.
- *Why:* Two reasons. First, users want a single place to track what they've bought. Second, every logged break is a data point — `ask_price` vs. our snapshot fair value is the foundation of our "we say something different from the herd" thesis (see Market Delta Watch below).
- *Who:* Engaged buyers; the people we most want to retain.
- *Can do:* Log breaks (pre or post), filter by time / platform / outcome, export to CSV, import from CSV.

**My Chase**
- *What it is:* Personal player watchlist. Heart any player anywhere in the app; see them collected on `/chase` with their latest EV, B-score, risk flags, and a link to the break that prices them.
- *Why:* Players are the unit collectors actually care about — not products. "I'm chasing Wemby" is a more natural mental model than "I'm chasing 2024 Topps Chrome Basketball."
- *Who:* Collectors with specific player targets.
- *Can do:* Save players, see them across every product they appear in, jump to the active break.

**Why this price? card**
- *What it is:* Expandable card inside the player drawer that decomposes the slot price into its layers — CardHedger baseline, lifecycle multiplier, score adjustments (prospect rank, sentiment, risk flags, hype), pool allocation, market markup.
- *Why:* Trust through transparency. The pricing model is the product — users (and Kyle's investors) need to see that it isn't a black box.
- *Who:* Skeptical users; anyone evaluating our credibility.
- *Can do:* Audit any single slot price end-to-end with sources cited.

**Pricing feedback (👍 / 👎)**
- *What it is:* Inline thumbs on every player row, team row, and verdict. Thumbs-down opens a category picker (too high / too low / wrong player / etc.) and saves to a feedback table.
- *Why:* Closes the loop. Users telling us when we're wrong is the cheapest, fastest source of calibration data.
- *Who:* Every consumer; one-click feedback.
- *Can do:* Flag a price as wrong, with category and optional notes.

---

### SME / contributor (Discord)

**`/insight` — sentiment and observation capture**
- *What it is:* Discord slash command. SMEs in the `#breakiq-insights` channel narrate what they're seeing ("Wemby is hot, his orange ref is going wild, base parallels are saturated"), attach up to 5 screenshots, and Claude parses it into structured updates — sentiment scores, risk flags, hype tags, asking prices, odds observations. Bot replies with proposed updates and ✅ / ✏️ Refine / ❌ Discard buttons.
- *Why:* Most market-moving signal isn't in CardHedger's sales data. It's "I just watched 14 breakers in a row not sell their Wemby slots" or "Bobby Witt Jr. just signed a $300M extension." We need a way to capture that, attribute it to the person who saw it, and feed it into pricing.
- *Who:* Allowlisted SMEs (currently Kyle + a small trusted group).
- *Can do:* Move B-score (sentiment), add risk flags, add hype tags, log asking prices, log odds observations — all from Discord, mobile-friendly, no website.

**`/break-price` — competitor ask capture**
- *What it is:* Same UX as `/insight` but single-purpose: capture the slot prices another breaker is asking. Screenshot a live break ask board, send it in, Claude pulls out team-by-team asks. Also available as a message context menu ("Apps → Capture break-price") for batch capture from existing messages.
- *Why:* This is the raw signal for our differentiation. Every `/break-price` capture becomes a row in our market-delta dataset — "their ask vs. our model" — which is the proof point for the pitch.
- *Who:* SMEs who watch other breaks (Kyle, contributors).
- *Can do:* Capture an entire team ask board in one screenshot, get it staged for review, apply with one click.

**`/url-source` — open-ended web ingestion**
- *What it is:* Point the bot at any article URL (Beckett write-up, ESPN draft analysis, NPB signing news). Firecrawl scrapes it, Claude parses it into proposed updates, same ✅ / ✏️ / ❌ flow.
- *Why:* Most non-game intel (signings, draft rankings, injury news) lives on the open web. This makes any URL a single-click ingestion path.
- *Who:* SMEs who follow the news.
- *Can do:* Turn an article into structured market observations attributed to that source.

**Refine flow (✏️ button)**
- *What it is:* If Claude got something wrong in the parsed proposal, click Refine, type the correction ("this was for Player B not Player A"), and the bot re-parses with your correction as authoritative input.
- *Why:* No model is perfect. The refine path means SMEs don't have to abandon a capture and re-do it — they teach the system in place.
- *Who:* Same allowlist.
- *Can do:* Iteratively correct a proposal until it's right, then apply.

---

### Admin / operational

**Product setup pipeline**
- *What it is:* End-to-end flow to onboard a new release: create product → import checklist (Topps PDF / Bowman XLSX / Panini XLSX / Upper Deck XLSX or URL) → match to CardHedger catalog → import odds → set pricing anchor strategy → set lifecycle (pre-release / live / dormant) → publish.
- *Why:* Every product follows the same shape. The pipeline turns "this took a week of manual work" into "this takes an hour."
- *Who:* Brody, eventually anyone with admin access.
- *Can do:* Onboard a new release in roughly an hour; re-import / re-match without losing per-variant configuration.

**Market Delta Watch (`/admin/market-delta`)**
- *What it is:* Two-section admin dashboard. Section 1: every break a user has logged — their ask vs. our snapshot fair value. Section 2: every `/break-price` capture — observed breaker ask vs. our model, including the recent captures panel and a Δ vs model column.
- *Why:* This is the proof page. It answers "is BreakIQ saying something different from the herd, at scale, in the right direction?" Verdicts: sample too thin / herd is tight / material spread / wide spread. Today both sections show wide spread on real data.
- *Who:* Internal first (Brody + Kyle). Eventually parts of this become public proof points for the pitch.
- *Can do:* See actual market-delta distribution per product, spot per-product calibration issues, screenshot for investor decks.

**Anchor strategy configurator**
- *What it is:* Conversational chat tool that lets the admin describe in plain English which variants should anchor a product's slot prices ("only count the auto parallels and the SuperFractor"), and the system proposes regex patterns + previews the new EV side-by-side with current.
- *Why:* Naive sets-weighted EV (averaging all variants) systematically under-prices high-end products because thin-comp 1/1s and SuperFractors dilute the math. Curated anchor strategies fix this without per-product code.
- *Who:* Brody today; later, anyone responsible for product calibration.
- *Can do:* Tune a product's slot pricing model in 5 minutes without code, preview impact before publishing.

**CardHedger data-health dashboard (`/admin/data-health`)**
- *What it is:* Per-product coverage table — how many cards CardHedger has priced, how many are stale, when we last refreshed. Plus a per-row "Probe CH" button that runs a live check.
- *Why:* CardHedger coverage gaps and our cache going stale are the two most common causes of "pricing looks wrong." This makes both visible at a glance.
- *Who:* Brody.
- *Can do:* Spot products that need a fresh catalog import, catch CH outages, see per-product confidence.

**Cron Status panel**
- *What it is:* On the admin home, a panel showing the last successful run of every background job (pricing refresh, catalog refresh, WaxStat scrape, etc.) and whether it's healthy.
- *Why:* Silent failures kill data quality. We need to see "the nightly pricing refresh hasn't run in 2 days" the moment we open admin, not 3 days later when a user complains.
- *Who:* Brody.
- *Can do:* Catch broken background jobs immediately.

---

### Data infrastructure (the moat)

**CardHedger integration**
- *What it is:* Live connection to CardHedger's pricing API. Every active product's CardHedger catalog is pre-loaded into our cache nightly; per-card prices are refreshed across three grades (Raw, PSA 9, PSA 10) on a stagger.
- *Why:* CardHedger has the sales data. We don't try to replicate it — we consume it and layer on top.
- *Can do:* Price tens of thousands of cards at fresh data, survive CH outages via cache, attribute every number back to its source.

**Track A — objective prospect rankings**
- *What it is:* Time-series table of prospect rankings (MLB Pipeline today; NBA / NHL / NPB to come). Scraped from authoritative sources, written directly because rank is objective fact. Movements flagged for admin review.
- *Why:* Prospect rank is the cleanest leading indicator for prospect card pricing. Anyone can copy CardHedger; nobody else has structured prospect rank attached to player records.
- *Can do:* Surface "Player X jumped from #47 to #12" as a material move; eventually feed it into the pricing engine.

**Track B — SME-sourced sentiment (multi-scope)**
- *What it is:* Sentiment captured via `/insight` at three scopes: global (about a player), product-scoped (about a player in a specific product), team-scoped (about a team in a specific product). Plus cascading reads that combine scopes with per-scope caps.
- *Why:* Sentiment is contextual. "Wemby is hot" globally is different from "Wemby in 2024 Topps Chrome is saturated." Multi-scope captures both.
- *Can do:* Differentiate sentiment by where it applies, attribute every observation to its source SME for longitudinal credibility analysis.

**WaxStat box pricing**
- *What it is:* Weekly scrape of WaxStat's aggregated sealed-box prices, broken out per format (hobby / Best / jumbo) per product. Overwrites the after-market case cost columns.
- *Why:* MSRP is rarely what cases actually sell for. After-market case cost is the right denominator for slot pricing.
- *Can do:* Keep `*_am_case_cost` fresh automatically; show MSRP and market side-by-side on the break page.

---

## Pricing Engine — The Equations

The engine is a layered calculation. Each layer has a purpose; they compose.

### Layer 1 — Per-card expected value (EV)

From CardHedger, for every card in a product, we have:

```
ev_low   = raw_price                  (or PSA 9 × 0.35 if raw is null)
ev_mid   = psa9_price                 (or raw if PSA 9 is null)
ev_high  = psa10_price                (or PSA 9 × 2.5 if PSA 10 is null)
```

EV is a sales-weighted aggregate from CardHedger's `card-fmv-batch` endpoint, with the `direct` vs. `estimate` source flagged for transparency.

### Layer 2 — Per-player EV per box

For every player in a product:

```
hobbyEVPerBox = Σ (variantEV × 1 / hobby_odds)
```

This sums every variant's EV weighted by how rare it is per box (odds). When odds are missing, we fall back to `evMid`.

The `1/1` filter: variants with `print_run ≤ 1` are excluded from the aggregate. A single $2,200 SuperFractor sale shouldn't pull a slot up by $4,400 because it shows up once every 5,000 boxes.

### Layer 3 — Anchor strategy (per product)

Some products use the full sets-weighted EV; some use a curated subset; some use curated + a fixed tail bonus for long-tail option value.

```
sets_weighted_all      → use every variant
curated_variants       → use only variants matching configured patterns
curated_with_tail      → curated + CURATED_TAIL_BONUS (0.15) baseline
```

If a curated config matches zero variants, we fall back to `sets_weighted_all` rather than zero out the slot.

### Layer 4 — Score modulation (the "effective score")

```
effectiveScore = clamp(buzz_score + breakerz_score, -0.9, 1.0)
                 (forced to 0 if is_icon)
```

Plus modulating layers:

```
+ Track A prospect adjustment    (from prospect_rank)
+ Track B sentiment              (multi-scope, with per-scope caps)
+ Hype tags                      (direction × strength × HYPE_MAX × decayFactor)
- Risk flags                     (retirement -0.80, suspension -0.50,
                                  legal -0.40, injury -0.30, off_field -0.25,
                                  trade -0.15; most-negative wins, no stacking)
```

Hype tags stack and decay linearly over their `decay_days`.

### Layer 5 — Lifecycle multiplier (math layer)

Pricing math itself adjusts based on where a product is in its lifecycle:

```
RELEASE_PREMIUM    = 1.15     (applied during pre-release window)
FRESHNESS_PREMIUM  = 0.20     (extra bump for first 30 days live, halflife 10d)
```

These are baked into `pricing_cache` rows — they represent "what this card is worth in this lifecycle window," not breaker markup.

### Layer 6 — Pool allocation (the slot price)

For each player in a team, their weight in the pool is:

```
hobbyWeight = hobbyEVPerBox × (1 + effectiveScore)
```

And the team's slot cost is:

```
slotCost = breakCost × (hobbyWeight / Σ hobbyWeights)
```

This is the engine math — "given a fixed pool of money (the break cost), how do we distribute it across teams based on their relative EV?"

### Layer 7 — Display markup (market reality)

Pricing math gives us "fair value." But breakers charge over fair value, so the consumer-facing number adds a lifecycle-aware markup:

```
MARKET_MARKUP_BY_LIFECYCLE = {
  pre_release: 1.40,
  live:        1.20,
  dormant:     1.05
}
```

The big number on screen is `fairValue × marketMarkup`. The small grey "model" line below shows pure `fairValue`. Verdicts (BUY / WATCH / PASS) run against the market-adjusted number.

---

## Ingress — Where data comes in

| Source | What we get | How often |
|---|---|---|
| **CardHedger API** | Per-card sales-weighted prices (Raw, PSA 9, PSA 10), confidence, set catalogs | Nightly (per-product staggered); on-demand via admin button |
| **Checklist parsers** (Topps PDF, Bowman XLSX, Panini XLSX, Upper Deck XLSX/URL) | Every card in a product, with parallels, print runs, and odds | At product import / re-import |
| **WaxStat scrape** | Sealed-box prices per format (hobby/BD/jumbo) per product | Weekly (Sunday 04:00 UTC) |
| **Discord `/insight`** | Sentiment, risk flags, hype tags, asking prices, odds observations — attributed to SME | Continuous |
| **Discord `/break-price`** | Competitor team-slot asks from screenshots | Continuous |
| **Discord `/url-source`** | Anything Claude can extract from an arbitrary web page | Continuous + scheduled re-scrapes |
| **MLB Pipeline scrape** | Top-100 prospect rankings (time series) | On-demand admin trigger |
| **Editorial scrapes** (per-product `editorial_urls`) | Beckett write-ups, market commentary | On-demand admin trigger |
| **PSA API** | Cert verification, grade, pop data | On-demand per cert lookup (Slab Analysis) |
| **User-logged breaks** (My Breaks) | Actual ask paid + snapshot of our number + outcome rating | Continuous |
| **Pricing feedback** (👍/👎) | Per-surface, per-entity user feedback with category + notes | Continuous |
| **Onboarding survey** | Experience level, collecting interests, platform, spend | Per new user |

---

## Egress — Where it goes out

| Surface | What users see | Who sees it |
|---|---|---|
| **`/break/[slug]`** (break analysis) | Per-team slot prices, format counters, inline deal-checker, "vs. herd" chips, Why-this-price card | Authenticated consumers |
| **`/analysis`** (deal checker) | Same verdict engine, un-coupled from a specific product | Authenticated consumers |
| **`/card-lookup`** (Slab Analysis) | Cert verification + pricing + max bid | Authenticated consumers |
| **`/chase`** (My Chase) | Player watchlist with latest EV and risk chips | Authenticated consumers |
| **`/my-breaks`** | Personal break log with filters, stats, CSV export | Authenticated consumers |
| **Discord proposals** | Bot DMs / channel replies with structured updates + ✅ / ✏️ / ❌ buttons | Allowlisted SMEs |
| **`/admin/market-delta`** | Two-section market-delta dashboard | Admin only |
| **`/admin/data-health`** | Per-product CardHedger coverage | Admin only |
| **`/admin/products`** (+ Cron Status panel) | Product roster, lifecycle, last cron run | Admin only |
| **PostHog events** | `verdict_observation_context_applied`, `pricing_feedback_submitted`, `break_analysis_run`, `observed_ask_prefilled`, etc. | Internal analytics |
| **Email** (Resend) | Waitlist invites, password resets, future digests | Approved users |

---

## How the layers reinforce each other

The moat isn't any one source — it's the combination, with full attribution:

- **CardHedger** gives us the floor (real sales data). Competitors can copy this.
- **Track A (objective prospect rankings)** layers on prospect cards. Nobody else has this structured at player-record level.
- **Track B (SME sentiment via Discord)** is the leading indicator CardHedger can't see — what insiders are watching live. Attribution back to specific contributors compounds over time.
- **WaxStat** keeps the denominator (case cost) honest.
- **My Breaks + `/break-price` captures** feed Market Delta Watch — the proof that we're saying something *different* from the herd, in the right direction.
- **Why-this-price card** makes the whole stack transparent. Users can audit every number.

Every observation is a row in our database, attributed to its source. That's the asset.

---

## Open questions / honest gaps

- **Track A is captured but not yet feeding the pricing engine.** Engine activation is the next gate (shadow mode first).
- **`/break-price` capture volume is still small** — we need more SME captures to make Market Delta Watch statistically robust per product.
- **Mixed-composition observations** (e.g. "20 Best + 5 hobby" bundles) aren't yet compared to a per-mix fair value — single-format observations work, mixed ones show `—` in the Δ column.
- **No public-facing proof page yet.** Market Delta Watch is admin-only. Pulling pieces of it into a public "how we calibrate" page is a near-term move.
