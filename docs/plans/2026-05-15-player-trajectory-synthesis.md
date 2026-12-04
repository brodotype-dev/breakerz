# Player Trajectory Synthesis Module — PARKED

**Status:** PARKED 2026-05-15. Concept is sound but the prescriptive-verdict trust moment is not the right thing to step into right now. Revisit triggers below.

## Context

Originated from the 2026-05-15 River (CardHedger co-founder) call. River observed on the call that "you have 7 to 10 days to capitalize from the time of a break" — i.e. break-slot value decays on a knowable curve. Our pricing math layer already applies a freshness decay (`FRESHNESS_PREMIUM = 0.20`, 10-day halflife, settled past 30d in `lib/pricing-refresh.ts`) but consumers only ever see the single point-in-time number.

Initial proposal was narrow: render the time-decay curve as a small chip on the slot table to make the decay visible. Brody redirected: this is a *research* concept, not a buy-decision pressure point — belongs in `PlayerDetailDrawer` where the user is already deep in research mode, not on the slot table where it would create purchase-timing pressure.

That redirect opened a bigger reframe. Looking at the Jung Hoo Lee drawer screenshot during the conversation: most variant price columns are dashes (sparse CH data on newer products). A per-variant trajectory chip would have rendered `—` on 18 of 23 rows. The right surface isn't per-variant; it's a single player-level synthesis module that pools every signal we have — CH price history + `breakerz_score` + `breakerz_sentiment_history` + `market_observations` (hype, asks) + `player_risk_flags` + release date — into one directional verdict.

That's the strategy doc thesis ("differentiated voice at the moment of decision") shipped as a single UI artifact.

## The original time-decay concept (still a piece of the puzzle)

The narrower idea — render the 90-day price trajectory for a variant or player — remains valid as one input to the synthesis module, not as a standalone surface. Captured here so it isn't lost:

- **Endpoint:** `getPricesByDay(card_id, days=90)` already wraps `/v1/cards/prices-by-card` in [lib/cardhedger.ts:403](../../lib/cardhedger.ts). Returns `{ prices: Array<{ date, price, grade }> }`. Wrapper exists, zero callers today.
- **Aggregation strategy if used at the player level:** sales-weighted average across all variants for the dominant grade (Raw for most newer products, PSA 10 for established stars). Volume-weighted by `90_day_sales` count.
- **Minimum-data threshold:** if N < 5 sales across all variants in 90d → don't render a chart; render text-only ("limited sale data — see SME signals below"). The synthesis verdict can still fire because SME insights + release context don't require sale density.

## The synthesis module — what it is

A single module rendered inside `PlayerDetailDrawer`, positioned between the existing "Hobby Slot $298" card and the "Baseline EV (mid)" / Pool Allocation rows. Three visible components:

### 1. Trajectory visual (UI options A + C combined)

- **Option A — mini line chart**, ~60–80px tall, full-width inside the module. Shows 90-day sales-weighted price for the player. Min/max prices labeled at their points; current price marked with a dot. Range badge + delta chip above the chart.
- **Option C — range-bracketed marker**, a horizontal bar showing 90-day min → max with a dot for where current price sits in the range. Answers "where in the historical range is this priced right now?"
- Below the chart: "based on N sales across M variants over 90d, sales-weighted, raw grade" — sample-size honesty.

### 2. Directional verdict

A single chip: **Heating Up / Holding / Cooling.**

Language locked 2026-05-15 — softer than "Bullish / Bearish" (which carries financial-trader register that doesn't fit the consumer audience and conflicts with the PR3 jargon-softening pass).

### 3. Reasoning pills

3–5 short pills under the verdict explaining the call. Each pill names a signal and its contribution. Example for a Heating Up player:
- `Price +18% / 30d`
- `SME sentiment +0.4 (3 insights)`
- `Hype: prospect-watch (Bowman Chrome cycle)`
- `Release: 6d out`
- `No risk flags`

The pills are how the user learns to trust the verdict. A verdict with one pill below it feels like a hunch; a verdict with four pills feels like a model.

## Inputs to the verdict

Full stack, prioritized:

1. **Price trajectory** — slope of the 90-day sales-weighted line (CH).
2. **SME sentiment** — current `breakerz_score` + the recent trend in `breakerz_sentiment_history` (Discord `/insight` parser output).
3. **Hype tags** — active `market_observations` with `payload.tag` and positive `direction` for this player or product scope.
4. **Risk flags** — active `player_risk_flags` (injury / suspension / legal / trade / retirement); single most-negative flag wins per `lib/score-modulation.ts` rules.
5. **Release context** — days since `products.live_since` (or until `products.release_date` for pre-release). Anchors which "phase of the curve" the player is in.
6. **Asking-price observations** — recent `/break-price` and `/insight` `asking_price` rows for this player; how the herd is currently pricing slots containing them.

Verdict rule sketch (not locked — to be calibrated when this thaws):

- Heating Up: ≥2 positive signals AND no dominant risk flag AND (price trajectory ≥ +10% OR fresh-release window)
- Cooling: ≥2 negative signals OR active high-severity risk flag (retirement / suspension)
- Holding: everything else

## Honest watch-out (the reason this is parked)

This is the spiciest thing BreakIQ has ever rendered. Today's surfaces are *descriptive* ("here's the EV"). This is *prescriptive* ("we think trajectory is up"). That's a brand-and-trust moment:

- When we're right, it's the entire value prop made legible.
- When we're wrong, it's loud — a user who buys based on a "Heating Up" verdict and loses money has a specific BreakIQ artifact to blame.

Prescriptive verdicts should ship only after the data feedback loop has tightened enough that we can defend them empirically (recovery-rate-per-user tracking, calibration error trending in the right direction, ≥3 months of `/break-price` capture density). We aren't there yet.

## Sequencing options when this thaws

**Lean V1 (two-signal):** Trajectory chart + verdict + 2 pills (price slope + breakerz_score). Ships in days. Risk: a 2-pill verdict feels under-evidenced.

**Full-stack V1 (recommended on thaw):** Trajectory + verdict + 4–5 pills covering price / sentiment / hype / risk / release. Ships in 1–2 weeks. Stronger trust foundation because the reasoning is visible.

Recommend full-stack on thaw — the trust foundation is the entire point; under-evidencing the first prescriptive surface BreakIQ ships is the worst version of this.

## Open decisions when this thaws

1. **Verdict thresholds.** What slope counts as Heating Up? What sentiment delta? Calibrated against `/break-price` observation data once N ≥ 50.
2. **Pill ordering.** Show negative signals first when verdict is Cooling? Show the strongest contributor first regardless of sign?
3. **Phase 2 placement.** Once the module exists, does a chip-sized version land on the main player row in `/break/[slug]` and `/chase`? Probably yes, but defer until V1 sticks.
4. **Variant-level chip resurrection.** The original per-variant `↗ +12% / 30d` chip in the variants table — backlogged here, ships only if drawer engagement data shows users want it.
5. **Disagreement signal.** When the verdict is Heating Up but `/break-price` observations are higher than our model price (i.e. herd is *also* heating up but possibly overheating), how do we render that? Probably a separate "vs. herd" line under the verdict.

## Triggers to thaw

- `/break-price` capture density ≥ 50 distinct asks across ≥ 10 products (validates the asking-price signal).
- Recovery-rate-per-user tracking is live (My Breaks Phase 2 / pull-value capture) so we can defend verdicts empirically.
- ≥ 1 month of `breakerz_sentiment_history` with ≥ 5 unique SME contributors so sentiment trend isn't a 1-person artifact.
- CH matching debug session with River closes the Topps Series 2 PSA-data gap, raising base sale-density across the catalog.

When 3 of 4 are met, this is the next prescriptive-surface bet.

## Critical files (when thawed)

- [components/breakiq/PlayerDetailDrawer.tsx](../../components/breakiq/PlayerDetailDrawer.tsx) — drawer host
- [components/breakiq/WhyThisPriceCard.tsx](../../components/breakiq/WhyThisPriceCard.tsx) — sibling card, sets the visual register and audit-trail pattern this module should match
- [lib/cardhedger.ts](../../lib/cardhedger.ts) `getPricesByDay` — unused wrapper, ready to consume
- [lib/score-modulation.ts](../../lib/score-modulation.ts) — risk_flag + hype_tag math; verdict rules should reuse the same precedence (most-negative risk flag wins, hype tags stack)
- [lib/observation-ranking.ts](../../lib/observation-ranking.ts) — composition × recency ranking helpers already shared client/server; usable for asking-price input ranking
- New: `lib/player-trajectory.ts` (probably) — pure verdict-computation module so the surface stays thin and the rule set is testable
