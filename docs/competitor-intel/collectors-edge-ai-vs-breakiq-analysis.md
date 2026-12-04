# Collectors Edge AI vs. BreakIQ — Competitive Analysis

**Date:** 2026-05-30. Originally read this as a CollX/Ludex peer (photo-scan valuation). **A scrape of the homepage flipped the verdict** — they ship a `/break` "Wax break calculator" and a "Quick Break mode" as part of the free-tier feature set. That's a direct lane overlap with BreakIQ. Treating as a live competitor pending a manual scrape of `/break`.

**Source:** scrape of `/` at `~/Downloads/collectorsedgeai.com_.2026-05-31T03_11_54.036Z.md`. `/break` itself is a JS-rendered SPA — couldn't fetch the calculator UI; analysis is based on the marketing copy + adjacent links visible on the homepage. **Hand-scrape `/break` and `/grade` before betting on these conclusions.**

---

## What Collectors Edge AI is

A **multi-vertical photo-scan card valuation app** with a recently-added wax break calculator. Built on top of manus.im (low-code AI platform — OAuth redirects through `manus.im/app-auth`), launched in beta-ish mode ("Everything is free during our launch period — no credit card needed").

### Surfaces from the homepage scrape

- Tagline: *"Know Your Collection's True Value — AI-powered pricing from real eBay sold data. Search any card, player, or character."*
- Input: text OR photo
- Index size: **20,863 cards valued** (very small — for comparison, CardHedger's catalog runs into millions of cards just on sports)
- Categories: Sports, Pokémon, Yu-Gi-Oh!, MTG, Comics
- Verdict primitive: BUY / SELL / HOLD (homepage "Card of the Day" shows a $2,300 Latias & Latios GX → **HOLD** verdict with rationale)
- Trending list mixes 1989 Upper Deck Griffey, 2025-26 UD hockey RC (Schaefer), Saquon NTreasures patch, Cam Dicker White Refractor — sports-first lean despite multi-vertical positioning

### Key surfaces (from "People Also Search For" links on the homepage)

- `/card-values` — how much is my card worth?
- `/card-grading-guide` — PSA vs BGS vs SGC
- `/market` — sports card market trends
- `/grade` — Should I grade my card?
- **`/break` — Wax break calculator** ← direct overlap
- `/players` — browse card values by player

### Free / paid

- **Everything free during launch.** No credit card.
- Account gates: "unlimited valuations, your personal vault, **Quick Break mode**, and price alerts."
- Pricing model post-launch not disclosed. Auth via manus.im OAuth.

### What we don't know yet (need `/break` scrape)

- Does the wax break calculator price *slots* or just total break EV?
- Does it use pull odds, or just a flat per-card multiplier × case count?
- Hobby vs BD vs Jumbo support?
- Per-player or per-team output?
- Multi-team / multi-format bundles?
- Does "Quick Break mode" mean "rapid input UX" (i.e. they had break ingestion volume problems and solved with a fast-path) or "Quick Break" the noun (8-spot quick breaks)?
- Data source attribution — is the break math eBay sold data only, or do they have a separate breaks pipeline?

---

## What BreakIQ is

Live-break slot pricing for sports cards. Pull odds × per-card EV × social-currency modulation × market markup → per-slot fair value at the moment of decision.

## Overlap — moved from "zero" to "real, but small lateral team"

The first pass had this as a CollX/Ludex peer. The `/break` and "Quick Break mode" references say otherwise.

| Area | Overlap |
|---|---|
| Card valuation | Yes — both surface "what is this card worth" using eBay-derived data |
| Break math | **Yes** — they ship a wax break calculator. Depth + accuracy unknown. |
| Slab Analysis equivalent | Yes — their `/grade` + `/card-values` ≈ our `/card-lookup` |
| Multi-vertical | They're broader (Pokémon, MTG, comics). We're sports-focused. |
| Pull odds | Unknown — likely not (Pokémon side has no pull odds analog at retail) |
| B-score / risk / hype layer | No public signal that they have one |
| Pre-release surface | No public signal |
| Real-time `/break-price` herd capture | No public signal |
| Discord SME network | No public signal |

The honest read: **they have a break calculator. We have a break engine + a moat (Discord `/insight` + Track A prospect rankings + per-product anchor configurator).** Whether their `/break` is a credible competitor or a thin marketing surface is the question — and we can't answer that without seeing the page.

## Side-by-side (with gaps where we don't know)

| Dimension | Collectors Edge AI | BreakIQ |
|---|---|---|
| Input | Photo scan or text search | Pick a break, configure format mix + teams + players, hit Run |
| Output | Per-card value + BUY/SELL/HOLD + (unknown) break number | Per-slot fair value + bundle verdict (BUY / WATCH / PASS) + market markup + audit trail |
| Truth source | eBay sold data | CardHedger sales aggregates + `/break-price` herd capture + Track A prospect rankings + SME observations |
| Catalog scale | ~20,863 cards | CH catalog (millions) + 2,889 active-product players in roster |
| Categories | Sports + Pokémon + MTG + Yu-Gi-Oh + comics | Sports (MLB, NBA, NFL, NHL) |
| Pull odds | Likely not | Yes — per-variant `hobby_odds` / `bd_odds` / `jumbo_odds` |
| Pre-release | Unknown | Yes — countdown, chase cards, hype layout, 90d historical comps |
| Social currency modulation | Unknown | Yes — B-score, risk flags, hype tags, Track A/B sentiment |
| Confidence | Unknown | Yes — CH confidence threaded through to player drawer (Strong / Solid / Stale / Cold) |
| Audit trail | Unknown | Yes — Why-this-price decomposition card |
| Distribution | Web app | Web app + PWA |
| Pricing | Free during launch | $9.99/mo Hobby, $24.99/mo Pro, 5 free analyses |
| Backend stack | manus.im (low-code AI platform) | Custom Next.js + Supabase + CardHedger + Claude |

The **manus.im backend** is worth flagging — it's a low-code AI app builder, which suggests the product was assembled quickly and the proprietary engine layer is thin. That doesn't make them harmless (loud + free + multi-vertical is a real distribution threat) but it shapes what they can credibly defend.

## Should we copy anything?

### ❌ Photo scan / OCR card recognition

Doesn't move our north star (recovery rate per user). Already commoditized. Don't.

### ❌ Multi-vertical expansion (Pokémon, MTG, comics)

Sports-only + Bowman roster is the strategic clarity. Adding TCG/comics dilutes the engine moat. Don't.

### ⚠️ One-word verdict on Slab Analysis (BUY / SELL / HOLD-shaped)

CEA's homepage "Card of the Day" wraps a price in a HOLD verdict with one-line rationale. Our `/card-lookup` returns a max-bid number without a verdict wrapper. Worth lifting the one-word verdict primitive ([AnalysisResultPanel pattern](../../components/breakiq/AnalysisResultPanel.tsx)) onto Slab Analysis for surface parity. Single-commit polish.

### ⚠️ "Card of the Day" / browseable surface as a SEO / acquisition layer

Their `/players` index and "Card of the Day" with rationale text are content marketing surfaces — they pull organic traffic on player names + card-of-the-day social shares. We have the data (`pricing_cache` + risk flags + B-score), no public surface. Defer until private beta ends and we want public traffic.

### 🟠 "Should I grade my card?" calculator (`/grade`)

CEA, Pallet, and us all have data to answer this. We don't surface it. Worth a Phase 2 hook on `/card-lookup` (raw + PSA 9 + PSA 10 from CH × grading fee × success-rate prior → expected ROI). Pallet has a sharper version of it (auto-alerts when a raw card is cheap enough that *all grades* are profitable). Logs as an icebox candidate.

### ❌ Pronunciation guides / player profile fluff

Cute. Not load-bearing. Don't.

### ❌ Build on a low-code AI platform

manus.im OAuth + 20K-card catalog suggests the depth tradeoff: speed-to-market for ceiling-on-defensibility. Wrong tradeoff for our engine.

---

## Verdict

**Updated read from the first pass.** CEA is no longer "adjacent — competes with CollX/Ludex." They've shipped a `/break` calculator + a "Quick Break mode," which puts them in our lane (or at the doorstep of it). The catalog depth, backend choice (manus.im), and "everything free during launch" framing suggest this is an MVP-stage competitor, not a mature one — but loud, multi-vertical, and zero-cost-to-try is a real distribution advantage if they iterate.

**Take-home actions:**
1. **Hand-scrape `/break`, `/grade`, and `/players` next session.** The strategic question is whether their break calculator does anything beyond `Σ(EV) / case_count` flat math, or whether they've actually solved per-slot pricing. We can't answer that from the homepage alone. Save the scrape to `docs/competitor-intel/collectors-edge-ai-break-scrape-YYYY-MM-DD.md` and update this doc.
2. **One-word verdict on Slab Analysis** — extend our existing BUY/WATCH/PASS pattern onto `/card-lookup` so the surface returns a verdict + max bid, not just a number. Single-commit polish.
3. **"Should I grade my card?" verdict on Slab Analysis** — log to icebox. We have the data (raw / PSA 9 / PSA 10 from CH × grading fee). Defer.
4. **Don't react with feature parity** — if their break math is shallow, our moat (pull odds, B-score, Discord `/insight`, Track A rankings, market delta vs herd, per-product anchor configurator, market markup, audit trail) is unreplicable on a manus.im stack. Defend the depth, don't chase the breadth.

The first-pass conclusion ("photo-scan lane is loud and crowded — stay out") still holds for the scan surface. **The new wrinkle:** the photo-scan lane vendors are extending *into* the break-math lane as their second act. Watch the cadence.
