# Audience: buyer, breaker, or both

**Status:** decided (dual-role), with one build gated on a test. Written 2026-11-28.

BreakIQ was built for the buyer: *"stop overpaying breakers."* This doc records
why that framing is now in question, a verified finding that reframes it, and the
decision that came out of it — **don't pivot, detect the role.**

Read with [north-star-and-feedback-loop.md](./north-star-and-feedback-loop.md) and
[product-strategy-map.md](./product-strategy-map.md). Where this doc and the
audience row of the strategy map disagree, this doc is newer.

---

## 1. The finding that reframes the question

`lib/engine.ts` already computes the breaker's price sheet. Not an approximation
of one — the actual thing:

```
hobbySlotCost = hobbyBreakCost × (hobbyWeight / totalHobbyWeight)
  where hobbyBreakCost = config.hobbyCases × config.hobbyCaseCost
```

That is **case-cost-share**: a case's cost divided among teams by EV weight. It is
what a breaker needs in order to post a price list that recoups the case.

[BACKLOG.md](../BACKLOG.md) P0 already identifies this, in its own words:

> That's **case-cost-share** — "the breaker's economic break-even split by
> EV-weight." It conflates two distinct things: (a) the breaker's logistical need
> to recoup `case_cost × markup`, and (b) the buyer's fair-value expectation.

The P0 is correct that this is the wrong formula **for a buyer**, and it writes
down the right one:

```
fair_team_slot = C × H × Σ_team_players(hobbyEVPerBox)
```

Its step 4 is *"Delete the legacy path."*

**So we do not have one broken formula. We have two correct formulas for two
different customers, and a ticket to throw one of them away.** Executing that
step as written would delete the breaker product before we had decided whether we
want one.

---

## 2. What the data says, measured 2026-11-28

| Asset | Rows | Read |
|---|---|---|
| `player_product_ev_snapshots` | 168,119 | Healthy. Best compounding asset we have; cannot be backfilled. |
| `market_observations` asking_price | 573, **all expired** | 18 captures, 2 contributors, May–Jun only, nothing in 5 months. |
| `user_breaks` (non-abandoned) | **3 — all Brody's** | **No other user has ever logged a break.** |
| `pricing_feedback` | 3 (2 Brody, 1 other) | |
| `user_chase_list` | 5 (**4 by other people**) | The only genuine non-founder engagement in the product. |
| Accounts / onboarded / paying | 5 / 2 / **0** | |

Two things follow that are easy to miss.

**The flagship buyer differentiator has never been seen by a user.** Every
consumer observation read filters `.gt('expires_at', now)`
([lib/break-page-data.ts](../../lib/break-page-data.ts) ×4,
[lib/analysis.ts](../../lib/analysis.ts) ×2). All 573 rows are past their 14-day
TTL. So the side-by-side observed-ask comparison — what
[execution-roadmap.md](./execution-roadmap.md) calls the highest single
user-perceived impact item — has rendered **empty in production for five months.**

**Admin dashboards do not prove consumer surfaces work.** `/admin/market-delta` is
analytics and does *not* filter on expiry, so it showed a healthy panel across the
same five months. Worth remembering past this doc: a healthy admin number is not
evidence a user can see anything.

**And a structural point about human capture.** A 14-day TTL with no refresh
mechanism cannot be kept populated by episodic human effort. 18 captures, five
months of silence, total expiry. That is not a motivation problem that better
capture ergonomics fixes — this table needs a machine source or it will always
read empty.

---

## 3. The decision: detect the role, don't pick an audience

Rather than choosing, ask who the user is and render the formula that already
exists for them.

| | Buyer view | Breaker view |
|---|---|---|
| Formula | `C × H × Σ hobbyEVPerBox` × market markup | case-cost-share (today's engine) |
| Framed as | "Expected pull value" | "Your break-even sheet" |
| Wants | A verdict | The math, to defend a number to their chat |
| Primary surface | Verdict + vs-ask comparison | [WhyThisPriceCard](../../components/breakiq/WhyThisPriceCard.tsx), promoted from drawer to main |
| Case cost | Admin-set (`hobby_am_case_cost`) | **User-editable** — they know what they paid |

Both numbers come from machinery that already runs: `computeSlotPricing`,
[lib/team-fair-value.ts](../../lib/team-fair-value.ts),
[lib/market-markup.ts](../../lib/market-markup.ts), `compressionMarkups()` with
per-product γ. **No new data collection.**

Why this beats a pivot: it costs one boolean column and one view toggle, and it
stops requiring us to know the answer in advance. The uncertainty in §5 is real
enough that committing either way now would be guessing.

### Positioning has to change either way

*"Stop overpaying breakers"* cannot coexist with selling breakers a pricing tool.
The durable frame is the **third-party reference price** — Kelley Blue Book, not a
hedge fund. Sellers quote it, buyers check it, neither owns it.

That frame is also strictly stronger strategically: being the reference *survives*
the market converging on our number, whereas an arbitrage thesis dies the moment
it is widely adopted. Note the corollary — if every breaker prices off our sheet,
we **cause** the herding the product was built to arbitrage. That is an acceptable
outcome only if we monetize being the reference rather than the gap.

### Two bright lines

1. **Never publish per-breaker scorecards or rankings.** Rating your customer for
   the benefit of your other audience makes you adversarial, and they leave.
2. **Breakers supply inputs, never outputs.** Their case cost is an input. Their
   slot prices are not.

> ⚠️ [breaker-identity-prd.md](../breaker-identity-prd.md) currently violates line 2
> — it makes the crowdsourced case-cost median the **default** feeding consumer
> slot prices, which would let sellers set the number buyers check. Fix before
> that PRD ships.

---

## 4. What a breaker would actually pay for

Not "better pricing." See §5 — they are probably not mispricing. Three jobs, in
descending order of how well our existing data serves them:

1. **"Price Thursday's break so it sells out."** Input their real case cost, format
   mix and case count; output a postable per-team list with `compressionMarkups()`
   at the product's γ and small slots clamped to case-cost-share + ~10% (the
   Fanatics floor recorded in [breaker-markup-validation.md](../breaker-markup-validation.md)).
   Replaces 20–40 minutes of spreadsheet work, several times a week. Zero new data.
2. **"Should I buy this case at $4,200?"** The sourcing decision — their
   highest-stakes recurring one, and nobody serves it. We hold both sides already:
   `waxstat_pricing_snapshots` for real market case cost ([waxstat.md](../waxstat.md))
   and total per-case EV from the engine, trended against the 168k
   `player_product_ev_snapshots` rows. Zero new data.
3. **"Prove my price is fair to my chat."** `WhyThisPriceCard` already decomposes
   the number with source attribution. For a breaker this is not accuracy, it is
   **conversion** — third-party justification reduces haggling and hesitation on
   stream. A rendering change.

Jobs 1 and 2 need no new ingestion at all. The gap is UI and framing.

**The one thing only breakers can give us:** manifests. A buyer sees one team's
pulls out of 30; the breaker opens every box and already keeps a spreadsheet
([north-star-and-feedback-loop.md](./north-star-and-feedback-loop.md) Path B says
so). Six months of P1 pull-data capture produced three rows, all Brody's — that
is structural, not a prioritisation failure. Breaker-side, the north star becomes
a byproduct of a workflow they already perform.

---

## 5. Why not to over-commit — the case for staying buyer-side

Taken seriously, because two of these are strong.

**Five users with no distribution is not a falsified hypothesis.** There is no
outbound anything in the codebase — [lib/email.ts](../../lib/email.ts) has invites
and waitlist and nothing else, no digest, no push. The app is auth-gated;
unauthenticated traffic bounces to `/waitlist`. Two of four non-founder accounts
completed onboarding. Combined with §2: no buyer has ever seen the buyer product.
*"They don't want it"* and *"they were never shown it"* are indistinguishable from
here, and pivoting on n=4 confuses the two.

**The flatter-than-EV finding does not prove breakers price deliberately.**
[breaker-markup-validation.md](../breaker-markup-validation.md) shows the market
pricing flatter than our EV in 8 of 10 captures, which reads as sell-through
optimisation rather than ignorance — and that would kill "breakers need better
pricing." But the doc self-labels *"signal, not gospel,"* n=10, 2 of 10 went the
other way, and its own caveat is decisive:

> "Market floors small spots" vs. "our model under-prices small spots" give the
> same residual.

Reading breaker sophistication into that residual is the same overreach as the
original mispricing thesis, with the sign flipped. **Neither reading is
established.**

**The buyer product is ~95% built; the breaker product is a PRD.** Shipped buyer
surfaces: `/`, `/break/[slug]`, `/analysis`, `/my-breaks`, `/chase`,
`/card-lookup`, verdicts, Stripe tiers, PWA, a full design pass.

**Breakers may be a worse market, not just a smaller one.** Thousands of serial
PYT buyers versus hundreds of volume breakers — and the big ones don't price
individually (Fanatics runs a company-wide blended margin). That is a B2B motion
with long cycles, which [product-strategy-map.md](./product-strategy-map.md)
already flagged and deprioritised with eyes open.

**Counterweight, and the strongest argument the other way:** frequency and
willingness to pay are not close. A breaker prices slots several times a week as
their job, so recurring use is inherent rather than manufactured, and $25/mo
against a $2,000+ case is rounding booked as COGS. A buyer buys episodically, and
$10/mo against a $50 slot is a 20% tax booked as discretionary spend. Zero paid
subscriptions across five accounts is consistent with that.

---

## 6. The test, before building the toggle

Under a week, no code.

- **Three breaker calls.** Kyle is the intro path (Town & Line / CardPulse). One
  question: *"Walk me through how you price your next break — show me the sheet."*
  Then: *"Do you keep a manifest of what each case pulled?"* Listen for whether a
  sheet exists, how long it takes, what they anchor on, and who holds manifests.
- **Make one sheet by hand, free,** for a real breaker's next break. Pick a matched
  product off `/admin/break-feed`, take their case cost, run `computeSlotPricing`
  with the product's γ and a cost+10% floor. Hand it over. Three signals at once:
  do they use it, does it sell through, do they credit BreakIQ on stream unprompted.
- **The prospect list already exists.** `upcoming_breaks` carries `breaker` names
  and their actual asks.

**Pre-registered kill condition.** If all three already have a sheet they are happy
with, build it from a template in ten minutes, and anchor on *"what the last guy
charged"* without caring about accuracy — then they will not pay for pricing. The
only remaining breaker product is the trust overlay (job 3), which is marketing
software and does not use our data moat. **That outcome means don't build the
breaker view.**

---

## 7. Status

**Decided:**
- Dual-role, not a pivot. Role detected, both formulas kept and labelled.
- BACKLOG P0 re-scoped from "delete the legacy path" to "label both."
- Positioning moves to third-party reference price.
- The two bright lines in §3, including the fix owed to the breaker-identity PRD.
- Ask in onboarding whether a user runs breaks. We have asked five users their
  experience, sports, platform and spend, and never this.

**Gated on §6:** the `/break/[slug]` view toggle itself.

**Correct under either audience, do regardless:** bridge `upcoming_breaks.price`
into `market_observations` (machine source for a table humans cannot keep
populated), and revisit the 14-day `expires_at` cliff — for competitive price
context a decayed 90-day window is more honest than a hard cliff that silently
empties the surface.

**Still open:** whether engineering is the constraint at all. Four accounts, two
onboarded, zero paying, one real action taken. That is answered by talking to
users, not by shipping.
