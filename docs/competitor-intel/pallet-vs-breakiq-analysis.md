# Pallet (pallet.trade / PalletTrade) vs. BreakIQ — Competitive Analysis

**Date:** 2026-05-30. Adjacent product on inventory (Pokémon singles, not break slots) — but **Whatnot is in their extension's surface list**, which is the cleanest live-break marketplace overlap with us. Worth tracking.

**Source:** scrapes of `/`, `/pro`, `/deals` in `.claude/worktrees/frosty-nash-7b45c6/[scrape archive]` — see file paths in `/tmp/pallet-scrape/`.

---

## What Pallet is

A **Pokémon-only deal-scoring + alerting layer** across major buy surfaces. Marketing tagline: *"Stop leaving money on the table. Start finding deals."*

### Surfaces shipped

- Web (pallet.trade) — live deals feed, set values, individual card pages
- **iOS app** (PalletTrade — App Store ID `6760375576`)
- **Android app** (Play Store: `com.pallettrade.app`)
- **Chrome extension "PalletTrade Pro"** — overlays color-coded badges directly on **eBay, Fanatics, Mercari, COMC, Rare Candy, and Whatnot**

### Data model

- Truth source: **TCGPlayer + Scrydex** (TCGPlayer market price + Scrydex's Pokémon catalog/imagery).
- Inventory tracked: eBay (buyout + auctions), Whatnot, Fanatics, Mercari, COMC, Rare Candy, and **vaulted on-chain marketplaces** (Courtyard, Beezie, Collector Crypt, Phygitals). Plus sealed product on eBay.
- Scored deal tiers, named:
  - 🔥 **Steal** — ≥30% below market
  - 💰 **Great Deal** — 20–29% below
  - 🎯 **Good Deal** — 10–19% below
- Rescored every 60 seconds.

### Pro tier — direct $/mo price point comparable to ours

- **$9.99/mo or $99.99/yr** ($8.33/mo annual), 7-day free trial.
- Same price ladder as our Hobby plan ($9.99/mo). Their Pro = our Pro on subscriber economics.
- Free tier has app deal notifications + grey extension badges only.
- Pro unlocks:
  - Color extension badges (green/yellow/red)
  - Click-to-flyout with price history, recent eBay sold comps, raw condition prices, PSA cert verification
  - **Grading ROI alerts** — "raw card is cheap enough that all PSA grades are profitable"
  - **Auction snipe alerts** — auctions ending ≤10min with ≤1 bid and ≥10% under market
  - **Seller dump alerts** — when a seller lists ≥3 under-market cards within 15 minutes
  - Desktop Chrome push notifications

### Monetization beyond subscription

eBay Partner affiliate (`#ad — As an eBay Partner, Pallet earns from qualifying purchases.`) on every deal link, plus the rover.ebay.com tracking. **Real second revenue lane** — every buy click pays them whether the user is free or Pro. We don't have an equivalent today.

---

## What BreakIQ is

Live-break slot pricing for sports cards — value of a slot in a break before you claim it. Different inventory (break slots, not singles), different sport (no Pokémon).

## Overlap — narrower than it looks, sharper than I thought

| Area | Overlap |
|---|---|
| Inventory | None on singles; **Whatnot is in their extension list** — same live marketplace as the sports breaks we monitor |
| Sport | None — they're Pokémon-only |
| Decision moment | Both "is this priced right vs. market, right now" |
| Primitive | Same: deal score = `(market − ask) / market`, banded into named tiers + colors |
| Monetization | Same $9.99/mo subscription; they have eBay affiliate on top |

The Whatnot detail is the one I missed in the first pass. They don't price *breaks* on Whatnot — they overlay singles pricing on listings that include singles. But it confirms Whatnot's surface is reachable by a Chrome extension, which is relevant if we ever ship a "BreakIQ companion extension" that drops our slot price next to a live break breaker's offered price during the stream.

## Side-by-side

| Dimension | Pallet | BreakIQ |
|---|---|---|
| Inventory | Singles + sealed product, listings | Break slots, pre-claim |
| Card scope | Pokémon TCG | Sports (MLB, NBA, NFL, NHL) |
| Truth source | TCGPlayer + Scrydex | CardHedger + per-product `/break-price` herd |
| Refresh cadence | 60-second rescoring | 24h CH cache; live ask-capture via Discord `/break-price` |
| Surfaces | Web + iOS + Android + Chrome ext | Web + PWA (no native, no extension) |
| Pricing | $9.99/mo or $99/yr | $9.99/mo Hobby, $24.99/mo Pro, 5 free analyses |
| Differentiated signal | Cross-marketplace deal aggregator + named tiered scores | Per-slot delta + pull odds + B-score + risk flags + market markup |
| Curated strategies | Grading ROI, auction snipes, seller dumps | Pre-release hype layouts, BreakIQ Insights debrief |
| Second revenue lane | eBay Partner affiliate per link | None today |

## Should we copy anything?

### ❌ Pokémon coverage

Out of scope. Sports + Bowman roster is the strategic clarity.

### ❌ Singles deal aggregation

CardHedger is the singles truth source; we don't compete on per-listing scoring of marketplaces. Different job.

### ⚠️ Named tiered deal score on `/break/[slug]` (we have the data, not the lexicon)

Pallet's 🔥 Steal / 💰 Great Deal / 🎯 Good Deal banding with **explicit threshold attribution in the marketing copy** ("≥30% off") is sharper than our current `vs herd: ±X%` chip. We already compute the same number on team rows (slice 2026-05-14 side-by-side). Worth borrowing the named-tier framing + 🔥/💰/🎯 emoji (or our own neutral icons) to make the chip more legible. Single-commit polish on [TeamSlotsTable](components/breakiq/TeamSlotsTable.tsx).

### ⚠️ Grading ROI alert primitive (clean Phase 2 idea on Slab Analysis)

"Notify me when a raw card is cheap enough that all PSA grades are profitable" is a sharp framing of the grade-or-flip question. We have most of the inputs already on `/card-lookup` (raw price, PSA 9 price, PSA 10 price, grading fee). Could turn that into a one-line verdict ("Grade this — PSA 10 ROI 4.2x net of fees"). Defer; logs as an icebox candidate, hooks into existing Slab Analysis surface, no new infra.

### 🟡 Whatnot-aware Chrome extension (real but heavy — file for later)

If a user is watching a live break on Whatnot, a browser extension that drops our slot fair value next to the breaker's listed price *in the stream UI* would be a brutal value-prop demonstration. Pallet has proven the extension distribution path works for card collectors on Whatnot. Heavy lift (extension build, real-time data plumbing, Whatnot DOM stability risk). Not a P0; revisit after `/break-price` capture volume + push notification infra are mature. Tracks against the existing Vision 5 / My Chase Phase 3 push notification arc.

### 🟡 eBay Partner affiliate as a second revenue lane

Pallet's `#ad` link on every deal is a free monetization layer. Our analog would be: when our Slab Analysis or break analysis returns a recommendation tied to a graded card or sealed product, link out through an eBay Partner affiliate URL. Small revenue per click, no UX tax if we attribute clearly. Defer until we have public/free traffic worth monetizing — pre-conversion private-beta traffic isn't worth setting it up for.

### ❌ Auction snipe alerts / seller dump alerts

Different inventory dynamic. Break slots don't have auction timers or sellers-with-multi-listing patterns. No transfer.

---

## Verdict

Pallet is now a **clearer reference architecture** than the first pass suggested:

- The product they shipped is the *singles*-flavored version of what BreakIQ does on *slots*. Same primitive (live deal score vs. market), same price point ($9.99/mo), same emoji/tier UX vocabulary, four distribution surfaces vs. our one and a half.
- Their cross-marketplace + Chrome extension reach is a real distribution advantage. We compete on *depth of signal* (pull odds, B-score, risk flags, market delta) — they compete on *surface coverage*.
- Whatnot being in their extension is the most actionable detail. It proves the technical path for a future BreakIQ companion extension on the same surface, scoped to live-break slot pricing instead of singles.

**Take-home actions:**
1. Adopt named tiered deal score chip on `/break/[slug]` (🔥 Steal / 💰 Great Deal / 🎯 Good Deal or equivalent) — single-commit polish on top of existing slice 2026-05-14 chip.
2. File "Grading ROI verdict on `/card-lookup`" in icebox — small surface gain, uses data we already have.
3. File "Whatnot companion extension" in icebox — high-impact, high-cost, depends on push notification infra.
4. File "eBay Partner affiliate on Slab Analysis recommendations" in icebox — wait for public traffic before wiring it up.

Pallet doesn't threaten our core thesis (they can't price a break, we can't price a Pokémon single) but they're a useful **product reference** for how a deal-scoring layer presents itself to collectors at scale.
