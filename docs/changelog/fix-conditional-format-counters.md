## 2026-12-05 — Format counters now appear only where we can actually price

A format got a counter if the product had a case cost for it. Whether the
engine could *value* those cases was never part of the test, and the two are
not the same thing — which is how the Jumbo tab shipped a board of $0 on every
product for seven months (fixed by hiding it in #296, properly here).

**What the jumbo dollars were doing.** Not inflating the verdict — vanishing
from it, which is the opposite of what #296 guessed and worth stating plainly.
`computeSlotPricing` allocates each format's break cost across that format's
pool; a pool with zero total weight allocates nothing, and the money does not
go anywhere else. `runBreakAnalysis` sums slot costs into `fairValue`, so the
ask covers cases the model has forgotten. Measured on a synthetic roster:

| mix | cash spent | fair value | lost |
|---|---|---|---|
| 1 hobby | $1,000 | $1,000 | $0 |
| 1 hobby + 1 BD | $1,800 | $1,800 | $0 |
| 1 hobby + 2 jumbo | $3,400 | $1,000 | **$2,400** |
| 2 jumbo only | $2,400 | $0 | **$2,400** |

A jumbo-only bundle gets `fairValue` 0, `computeSignal(0, ask)` returns
`valuePct: -100`, and the user is told PASS as hard as the scale goes however
good the break is.

**The gate is now derived, not declared.** `JUMBO_PRICING_AVAILABLE` /
`isFormatPriceable` are gone, replaced by `priceableFormats()` +
`poolMembership()` in [lib/engine.ts](../../lib/engine.ts): a format is offered
when the product has a case cost **and** its pool has a member. That self-heals
— the day a jumbo set count is populated, the format comes back on its own,
with no constant for anyone to remember to flip, and the invariant script
proves it by giving a roster `jumbo_sets: 1` and watching jumbo return and
conserve.

The three pools fail differently, for structural reasons rather than
per-product data ones: hobby gates on `player_products.hobby_sets`, a real
column, full on all 11 active products; BD does not gate at all and weights by
`evMid`, a cruder basis that still conserves the money, so BD stays; jumbo
gates on `p.jumbo_sets` and `player_products` **has no such column** (42703,
re-verified against prod 2026-12-05).

**Each caller decides what to do about a short mix.** `runBreakAnalysis` now
reports `unpriceable` on its result instead of silently pricing part of a
bundle. `POST /api/analysis` returns 400 — a verdict is the product there, so a
partial one is worse than none. `POST /api/my-breaks` still records the break,
because someone who really bought a jumbo break has to be able to log it, but
writes `null` to `snapshot_fair_value` / `snapshot_signal` /
`snapshot_value_pct` rather than a number it knows is short. Those columns are
already nullable for the log-after-the-fact path, and Market Delta Watch only
reads rows carrying both an ask and a fair value — so a null keeps the bad
number out of calibration instead of quietly biasing it.

Also settles the MSRP-vs-AM disagreement #296 left open: the View Format
control tested MSRP only while the counters tested MSRP-or-AM, so 2025 Topps
Cosmic Chrome Football had a jumbo counter with no jumbo view. Both now use
MSRP-or-AM, which is what the engine actually spends.

`/analysis` holds no roster client-side, so the pool half of the test is
computed in `GET /api/analysis` and shipped per product (one extra query, in
200-UUID chunks per gotcha #11). Verified across all 11 active products: the
three that charge for jumbo now offer only what they can price.

New `npm run verify:formats`
([scripts/verify-format-gating.ts](../../scripts/verify-format-gating.ts))
asserts the conservation property that was violated — for every offered format,
cash in equals fair value out — plus pool membership, the gate, the exact size
of the loss on an unoffered format, and the self-heal.

My Breaks still offers Hobby / Jumbo / BD and keeps its original tooltip. It
records a purchase rather than pricing one, and its CSV import parses a jumbo
column.
