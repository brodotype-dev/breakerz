# HobbyMonitor vs. BreakIQ — Competitive Brief

**Source surface (this folder):**
- [App Store listing](https://apps.apple.com/us/app/hobbymonitor/id6746389046) — verbatim app description + IAP price ladder + feature list
- [card-grading-ai.hobbymonitor.com](https://card-grading-ai.hobbymonitor.com/) — AI grading subdomain (SSR'd, full content)
- [hobbymonitor.com](https://www.hobbymonitor.com/) — main app (JS-rendered SPA; main listing pages unreadable without a real browser)

**Date:** 2026-05-21. Written when Brody flagged HM as a competitor with overlapping data surfaces.

---

## What we couldn't see (read this before trusting anything below)

`hobbymonitor.com` is a fully client-rendered SPA. The three pages Brody specifically asked about — `/prospects`, `/release/2025-topps-cosmic-chrome-football`, `/insights` — returned only page titles via WebFetch. Firecrawl was unavailable at write-time (MCP server holding a stale token; rotate per gotcha #9 in CLAUDE.md to unblock).

Everything in the "Data source inferences" section below is reasoned from the App Store copy + URL structure + standard industry feeds, **not** from inspecting their actual rendered data. Treat as a hypothesis the next contributor should verify with a real browser or refreshed Firecrawl token.

What we did read directly:
- App Store listing (verbatim app description, IAP tiers, developer = HobbyMonitor LLC)
- Grading subdomain (full pitch, detection dimensions, accuracy claim, scan-tier pricing)
- URL inventory via web search

---

## What HobbyMonitor is solving

A generalist **"trading card command center."** Three surfaces stacked on one app: track what you own, decide whether to grade what you own, research the broader market. Acquisition wedge appears to be the AI grading tool (5 free scans/mo), funneling into collection + insights upsells.

## What BreakIQ is solving

We're solving *"should I claim this slot in this live break right now?"* — the moment-of-decision break-buy. HM helps you research and manage cards you already own or might buy raw; we help you decide whether to spend $400 on a Dodgers slot in the next 60 seconds before the stream closes the team.

The two products overlap on **research-the-hobby** surfaces (prospect data, checklist data, release calendar, price movement signals). They diverge sharply on the decision context — HM has no slot pricing, no break analysis, no breaker market intelligence.

---

## Product surfaces (verbatim from App Store)

1. **Collection Tracking** — multiple collections, manual or scan-based card entry, visual layout, optional price tracking, shareable collections.
2. **Pre-Grading Estimates** — photo upload, ~30s grade estimate against PSA/BGS/SGC/CSG scales.
3. **Insights** — "Bowman prospect ratings, watchlists, and value scores," "Market Pulse for on-demand card market research," "Product checklists for upcoming baseball, football, and basketball releases."

Additional surfaces from URL inventory:
- **Windows desktop bulk scanner** ([/desktop](https://www.hobbymonitor.com/desktop)) — bulk card scanning workflow we don't touch.
- **Find on eBay button** — eBay is the universal linkout destination, suggesting eBay sales are the canonical pricing signal.
- **1st Prospects Only filter** — Bowman-specific (1st Bowman cards), confirms Bowman checklist parsing.

## Pricing (App Store IAP, USD)

| Tier | Monthly | Annual | Grading scans/mo |
|---|---|---|---|
| Free | $0 | — | 5 |
| Premium | $5.99 | $59.99 | 25 |
| Pro | $12.99 | $124.99 | 75 |

For comparison, BreakIQ Hobby is $9.99/mo (10 analyses) and Pro is $24.99/mo (unlimited). BreakIQ is ~2× the price at every tier. Defensible only if our slot-pricing math is meaningfully more valuable than HM's broader toolset, which we believe but haven't yet measured in revenue terms.

## AI grading detail (from grading subdomain — directly read)

Detection dimensions:
- **Corners** — soft / dinged / bent / fraying
- **Edges** — chipping, roughness, damage
- **Surface** — scratches, print defects, staining, creases
- **Centering** — explicit percentages, e.g. "55/45 left-right, 52/48 top-bottom"

Accuracy claim: *"estimates typically fall within 1 grade of professional results."* Acknowledges AI cannot replace physical inspection.

This is a credible wedge. We already use Claude vision on `/break-price` capture — the model capability is in our stack, just not productized as a consumer surface.

---

## Data source inferences (where their data is "really" coming from)

**`/prospects` — Bowman prospect ratings + value scores.**
- App Store copy calls them "HobbyMonitor ratings" and "value scores" — proprietary derived metrics, not licensed ranks. Same structural play as our `breakerz_score` + `effectiveScore`.
- Card pricing almost certainly an eBay-sold-listings feed (their own scraper or third-party like 130point/SportsCardsPro). "Find on eBay button" confirms eBay as the linkout endpoint. No public evidence of a CardHedger-style API partner.
- No evidence they cite MLB Pipeline / Baseball America / ESPN ranks. If they wanted to, the data is public (CSV / scrape) — same as our deferred Track A objective-prospect-attributes plan ([../plans/2026-05-12-prospect-attrs-and-cascading-sentiment.md](../plans/2026-05-12-prospect-attrs-and-cascading-sentiment.md)).

**`/release/2025-topps-cosmic-chrome-football` — product checklists for upcoming releases.**
- Same problem we already solved: Topps/Panini publish checklist PDFs/XLSX; Beckett re-publishes cleaner XLSX versions. They almost certainly run the same parser flow ([../../lib/checklist-parser.ts](../../lib/checklist-parser.ts) is our equivalent).
- Hockey is unconfirmed — App Store mentions only baseball/football/basketball, matching our private-beta scope.
- "Preorder and release dates" — manufacturer-published, same source we use for `products.release_date` + `lifecycle_status='pre_release'`.

**`/insights` — Market Pulse + blog articles.**
- Two distinct things bundled: (a) editorial content like ["How to Appraise Sports Cards Like a Pro"](https://www.hobbymonitor.com/insights/how-to-appraise-sports-cards-like-a-pro) — SEO content marketing, plausibly human-written or LLM-assisted; (b) "Market Pulse for on-demand card market research" — sounds like automated price-movement detection on their eBay-sale dataset (movers/decliners over a window). Effectively their version of Card Ladder's top-movers + our deferred top-movers chip.
- No author bylines visible from search results — likely centralized brand voice rather than analyst attribution.

**What they almost certainly DON'T have** (absence of evidence in App Store copy + generalist positioning):
- Live break slot pricing or break-buy decisions.
- Per-team / per-format slot EV math (the BreakIQ core moat).
- Discord SME observations (our cascading-sentiment + `/insight` + `/break-price` layer).
- Per-product anchor strategies, lifecycle-aware multipliers, market markup display.
- Breaker-side market intelligence (asking-price observations, breaker market delta).

---

## Where they're stronger than us

1. **AI grading** is a real product surface they sell directly; we don't have one. Their detection rubric is specific and pricing is aggressive ($5.99 for 25 scans).
2. **Collection management** with bulk scanning (Windows desktop app) is a workflow we don't touch. Collection-tracking-as-funnel is a meaningful surface for the broader hobby audience, not just break buyers.
3. **Generalist positioning** lets them sell to anyone in the hobby. BreakIQ's "stop overpaying breakers" wedge is sharper but smaller TAM. Worth being explicit that we've chosen depth over breadth.
4. **Price ladder is ~2× cheaper.** A $5.99 entry tier is a much easier upgrade ask than $9.99.

## Where we're stronger than them

1. **Live-break slot pricing.** HM helps you research what you already own or might buy raw; we help you decide whether to claim slot in a stream that closes in 60 seconds.
2. **Multi-source pricing model** — CH sales aggregates + (in progress) Track A objective attrs + Track B SME sentiment. HM appears to rely on a single signal (their eBay feed) — no SME layer, no risk flag layer, no hype layer.
3. **Audit trail.** Our "Why this price?" decomposition ([../../components/breakiq/WhyThisPriceCard.tsx](../../components/breakiq/WhyThisPriceCard.tsx)) makes the model legible. HM's "ratings" appear to be a black-box score.
4. **Breaker market delta.** [/admin/market-delta](../../app/admin/market-delta/page.tsx) measures whether the herd is wrong vs. our model — that's the differentiation thesis. HM has no equivalent because they're not pricing live break slots.

---

## Strategic implications

- **They're not really a competitor for break buyers.** They're a competitor for *the hobby attention budget* — the user choosing where to spend their $5.99–$12.99/mo before they buy breaks at all. We should still differentiate sharply because the user's mental model is "I'm spending on hobby tools."
- **AI grading is a credible wedge.** If we ever want a consumer-acquisition surface that isn't "log a break," AI grading is on the menu — we already use Claude vision on `/break-price`. The unit economics ($5.99 for 25 scans) suggest it's a low-margin lead-gen tool for them, not a profit center.
- **Their data sources are the same public ones we use.** No proprietary feed advantage. Our moat has to come from the cascade (objective attrs + SME sentiment) and the slot-pricing math, not from data they don't have.
- **Pricing pressure is real.** If HM is at $5.99/mo and BreakIQ Hobby is $9.99/mo, we either (a) make the value prop crystal clear, (b) cut the entry tier, or (c) defend with the moat features they can't replicate. Worth revisiting [../cost-analysis.md](../cost-analysis.md) when we have a private-beta cohort to measure WTP from.

---

## Follow-ups to backfill this doc

When Firecrawl is healthy again (rotate token per gotcha #9), scrape:
1. `/prospects` — capture actual column headers, sample 10 rows verbatim. Open question: do they show source attribution (e.g. "MLB Pipeline rank") or only proprietary scores?
2. `/release/2025-topps-cosmic-chrome-football` — capture checklist structure, parallels with print runs/odds, per-card pricing.
3. `/insights` — capture feed structure (article vs. automated alert), authorship visibility, content cadence.
4. `/prospects/john-gil-1011` — single prospect detail page, validates whether they cite external ranks.

This doc should be revised, not appended, once we have direct-read data.
