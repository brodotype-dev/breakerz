# Variant dedupe + data repair — state, change, and rollback

**Written 2026-11-29, overnight run.** Read this first if picking up cold.

Brody asked for a clear before / changing / after picture before live slot
prices move. This is that document. It is written to be readable in the
morning without re-deriving anything.

---

## How we got here

A 95%-accuracy spot-check of a third-party checklist against our own
`2025 Topps Chrome Football` import found the opposite of what we expected:
**our data was the dirtier side.** Pulling that thread surfaced a sequence of
defects, each of which was putting a wrong number in front of a user.

The chain, in the order it was found:

1. Corrupted player names (`JaTMarr Chase`, `DeMAR DeROZAN`) that were
   duplicate rows, not typos.
2. In three of five of those, the **corrupted row held all the real data** and
   the correctly-named row was an empty shell on a $2–$4 floor. Deleting, which
   was the plan, would have destroyed the only CardHedger-bound variants those
   players had.
3. Phantom team slots — `players.team` is global and slots sell by current
   franchise, so a relocated club starves the slot people can actually buy.
   2025 Prizm had a `Houston Oilers` slot holding Warren Moon and $81 of EV.
4. **Stephen Curry at EV Low $461,436** next to EV Mid $4,964 on a live
   consumer page, from three unordered EV legs.
5. ~34,200 excess duplicate variant rows, which is the subject of this doc.

The through-line: **every one of these was invisible because nothing checked.**
That is why the QA section at the end matters more than the cleanup.

---

## Current state (measured, not assumed)

| Measure | Value |
|---|---|
| `player_products` | 10,833 |
| …carrying duplicate variants | 2,753 |
| …**active + slot-eligible with duplicates** | **595** |
| Excess variant rows (all 4 fields identical) | **34,200** |
| Worst single duplication | **10 copies** of one card |
| `pricing_cache` rows priced from their own product's cards | 2,136 of 6,316 (**34%**) |
| Rows with inverted EV legs | **0** (repaired today; was 121 on active products) |
| Phantom team slots | **0** (repaired today) |

Active products affected, and the number of slot players whose EV moves:

| Product | Slot players | With duplicates | **EV will move** | Worst |
|---|---|---|---|---|
| O-Pee-Chee Platinum Hockey | 246 | 246 | **246** | 10 copies |
| 2025-26 Topps Cosmic Chrome® Basketball | 199 | 199 | **199** | 2 copies |
| 2026 Bowman Sapphire Baseball | 150 | 150 | **150** | 2 copies |

---

## Why this moves prices — the mechanism

Per-player EV is a **sets-weighted average** over that player's variants
(`setsWeighted` in [lib/pricing-anchors.ts](../../lib/pricing-anchors.ts)):

```
evMid = Σ(variantEV × sets) / Σ sets
```

A duplicate row contributes its value *again, at its own weight*.

The crucial consequence, and the reason the BACKLOG was wrong to call these
harmless: **if duplication were uniform across a player's variants it would
cancel out of the average.** It is not uniform. Worked example:

```
variant A = $100 (sets 1), variant B = $10 (sets 1)

A duplicated 3x:  (100 + 100 + 100 + 10) / 4 = $77.50   ← what we serve
deduped:          (100 + 10) / 2             = $55.00   ← what is true
```

That error then compounds into the slot, because
`slotCost = breakCost × (playerWeight / Σ playerWeights)`
([lib/engine.ts](../../lib/engine.ts)) — so a player whose inflation differs
from their product-mates' takes weight from everyone else in the break.

**All 595 affected players are non-uniform.** Not one of them cancels out.

The BACKLOG dismissed these rows because *averaged EV doesn't notice
duplicates*. That reasoning is correct for a uniform duplicate and wrong for
everything we actually have.

---

## What is changing

Delete excess rows on the key
`(player_product_id, variant_name, card_number, cardhedger_card_id)`,
keeping the oldest row per key.

> ### ⚠️ The key below was WRONG. Corrected after independent verification.
>
> `(pp, variant_name, card_number, cardhedger_card_id)` **destroys 2,460 real
> rows on O-Pee-Chee Platinum Hockey.** Every OPC row has
> `cardhedger_card_id IS NULL`, and `GROUP BY` treats NULLs as equal, so the
> base card and its /50 and /199 parallels — all named `Base` with the same
> card number, distinguished *only* by `print_run` — collapse into one row:
>
> ```
> variant_name='Base', card_number='E-191', print_run=NULL   ← base
> variant_name='Base', card_number='E-191', print_run=50     ← /50 parallel
> variant_name='Base', card_number='E-191', print_run=199    ← /199 parallel
> ```
>
> Invisible today because OPC is pre-release with no CH-matched variants. The
> loss would have surfaced silently the day it went live, unrecoverable.
>
> **Corrected key: add `print_run`.** OPC excess drops 3,984 → 1,524 and
> *every other product is unchanged*. Verified.
>
> Adding `match_tier` as well takes Cosmic Chrome's excess to **0**, which
> proves its 199 "duplicates" are not identical rows at all: they are
> two-writer provenance pairs, `ch-native` (confidence 1.0) from
> `variants-from-catalog` and `exact-variant` (0.98) from the
> `match-cardhedger` admin pass, with no unique constraint to stop either.
> My "identical in every meaningful field" claim was wrong — they differ in
> `match_tier`, which the admin product page reads. Deleting arbitrarily picks
> a provenance tier, so the delete must choose deliberately.

| Key | Excess rows | What the extra rows are |
|---|---|---|
| `(pp, variant_name, card_number)` | 40,189 | includes same name+number against **different** CH cards — genuinely distinct cards |
| `(pp, cardhedger_card_id)` | 36,209 | includes 26 distinct parallels sharing one CH card — a real mis-binding, not a duplicate |
| `(pp, name, number, card_id)` | 34,200 | **destroys 2,460 real OPC parallels** — do not use |
| **`(pp, name, number, card_id, print_run)`** | **31,740** | the correct key |

**And a unique index must land in the same migration**, or the duplicates
return on the next hydrate + match cycle. That is what created them.

---

## Measured future state

Independently verified (the agent proposing a change is the wrong one to
confirm it). The headline is that **the dedupe is nearly a no-op on the live
surface**, and much smaller than the raw row count suggests:

| Product | Excess rows | With a CH id | Players whose EV moves | Mean Δ | Max Δ |
|---|---|---|---|---|---|
| 2025-26 Topps Cosmic Chrome® Basketball | 199 | 199 | **145** | $4.93 | $128 |
| O-Pee-Chee Platinum Hockey | 3,984 | **0** | 0 | — | — |
| 2026 Bowman Sapphire Baseball | 150 | **0** | 0 | — | — |
| the other 8 active products | 0 | 0 | 0 | $0 | $0 |

~30,000 of the excess rows sit on **inactive** products. Nobody sees them.

**The direction is systematically one way: EV goes UP, 128 players up vs 17
down, mean +3.78%.** Our prices on that product have been biased *low*, not
merely noisy. The cause is exact — every duplicate on Cosmic Chrome is the
`Base` variant doubled, on all 199 players, and nothing else. Base is the
cheapest card in the pool, so double-weighting it drags every mean down.

Slot impact at a 1-case hobby reference: **one team moves more than 5%**
(Sacramento Kings, −5.68%). 26 of 31 teams move up slightly.

### But do not bank the +3.78% as an improvement

Every variant on Cosmic Chrome has `sets = 1` and `print_run = NULL`,
including `SuperFractor` — a true 1/1. So the `print_run > 1` guard in
`lib/pricing-refresh.ts` is **inert on this product**, and the EV is an
unweighted mean treating a Base (hobby_odds 764) and a 1/1 as equally likely.
The duplicated Base was accidentally nudging weight *toward* the card a
breaker actually pulls. Removing it is internally more consistent but
directionally *away* from a pull-weighted expectation. The real bug there is
the unpopulated `sets`/`print_run`, not the duplicates.

---

## Rollback

`snapshot_predupe_20261129` — taken before any deletion, `REVOKE`d from
`anon`/`authenticated` per gotcha #12. One row per `player_product`:

- served `ev_low` / `ev_mid` / `ev_high`, `confidence`
- `variants_priced` / `variants_total` as served
- `variants_stored` vs `variants_distinct` (the duplication, preserved)
- product, player, team, `insert_only`, `is_active`

Deleted variant rows are additionally archived before removal. Restoring is
re-inserting from the archive and re-running the refresh.

---

## Ordering (this matters — it is not arbitrary)

1. **`.order()` on the unordered paginated reads first.** Gotcha #14, and the
   likely *cause*: three of the five loops are **write** paths over
   `player_product_variants`. Deduping before this lands means the duplicates
   regenerate on the next hydrate. Running as `task_92f8b69f`.
2. **Dedupe variants.**
3. **Merge duplicate players** — after variants, because merging re-parents
   `player_products` and would otherwise fold two already-duplicated sets
   together.
4. **Refresh pricing** on affected products, then diff against the snapshot.

---

## The bigger finding: the dedupe is not the main distortion

On the one active product the dedupe touches, the **duplicates are worth
+3.78%. One fabricated CardHedger price is worth 15.3% of the entire case.**

`ch_price_cache` has nine rows with `psa9_price` of **exactly 5000**. All nine
belong to **Maxime Raynaud** — every psa9=5000 row in the 157,026-row cache is
the same rookie. His Base card reads:

```
raw $2.99   ·   psa9 $5,000   ·   psa10 $32.10
```

Ten of his 17 priced variants carry `ev_mid = $5,000`, giving him an EV of
$2,950 — **15.3% of a $4,632 case on one player**, and single-handedly causing
the Kings' −5.68% slot move. Same shape on **James Harden**: raw $2.47 / psa9
$1,785.50 / psa10 $21.65, EV $1,205, 6.25% of the case.

`deriveEvLegs` did not catch it, and the reason is instructive: it policed the
**wings and trusted the centre**. For Raynaud, `highUsable` failed and
`rawUsable` passed, so `low <= mid <= high` held perfectly around a fabricated
middle. Exactly the Curry failure, in the one leg the clamp wasn't watching.

**Fixed 2026-11-29**: a `psa9` more than 20× its own raw *and* more than 20× its
own PSA 10 is discarded. The AND matters — a grading premium over raw is normal,
and exceeding a thin PSA 10 is normal; only both at once is impossible.

The lesson generalises past this bug: **an invariant that holds is not evidence
the number is right.** Curry violated the ordering and got caught. Raynaud
satisfies it and is just as wrong.

---

## Known, not fixed tonight

- **`hobby_autos_per_case` is NULL on all 26 products**, so PYP has never
  produced output for anyone. Deliberately not filled: the value is real-world
  product knowledge, and inventing it would fabricate pull rates straight into
  pricing. Needs Brody/Kyle, or derivation from a sell sheet.
- **110 further duplicate player identities**, including 4 Unicode NFC/NFD
  twins that are byte-different, visually identical, and therefore invisible to
  `UNIQUE(name, sport_id)`. Nikola Jokić is currently counted **twice** in one
  active product's slot roster.
- **O-Pee-Chee Platinum Hockey is `pre_release` 192 days past release**, so it
  is taking the 1.40× pre-release markup on 450 players and has zero EV
  snapshots.
- **66% of prices are still not computed from their own product** (sibling rung
  or floor). `pricing_cache.pricing_basis` now exists to make that visible; the
  write and read paths are not yet wired.
- The gotcha #15 collapse signature still fires 4–10 times on every cache-miss
  night. The headroom fix shrank the blast radius; it did not close the hole.

---

## A decision only Brody can make: what does `players.team` MEAN?

External verification against live ESPN rosters found **~35 players on active
products whose team is not their current team**, worth roughly **$18,700 of EV**
— LeBron James ($6,914, now a 76er not a Laker), Ja Morant ($2,134, Portland
not Memphis), James Harden ($1,205, Cleveland not the Clippers), Dexter
Lawrence II ($1,072, Cincinnati not the Giants).

**I did not change any of them, and I think changing them would be wrong.**

Every active product is a *past-season checklist*. And in a real break, cards
are assigned by **the team printed on the card** — you buy the Lakers slot, you
get the Lakers cards that were pulled. A 2025-26 Topps Chrome LeBron shows him
as a Laker, so the breaker hands it to whoever bought the Lakers. Repointing him
to Philadelphia would send his EV to a slot that will never receive his card.

So for slot pricing, **checklist-team is the correct semantic**, and those 35
rows are right as they stand.

### Why the franchise normalization was still correct

These two cases look alike and are not:

| Case | Both slots exist in a modern break? | Correct action |
|---|---|---|
| **Relocation** — Warren Moon "Houston Oilers" | **No.** No breaker sells an Oilers slot; the franchise is the Titans. The card had nowhere to land. | Normalize ✅ (done) |
| **Transfer** — LeBron "Lakers" → 76ers | **Yes.** Both are live slots, and the card says Lakers. | Leave ✅ (done — i.e. nothing) |

The distinction is whether the old label still names a buyable slot. That is
why tonight's franchise work stands and the roster "corrections" must not be
applied.

**RESOLVED by Kyle, 2026-12-01.** `2025-26 Bowman Basketball Sapphire` is a
college/NIL set listing AJ Dybantsa as `BYU` ($1,857), and the question was
whether the slot is "BYU" or "Washington Wizards". Kyle: **BYU — because he was
still undrafted when the product was released.**

That answer is worth more than the one case, because it supplies the general
rule the three sections above were circling without naming:

> **`players.team` is the team as of the product's RELEASE DATE, not the
> player's current team.**

Every case in this document falls out of that single rule:

| Case | Team at release | Correct value | Why |
|---|---|---|---|
| AJ Dybantsa, Bowman Sapphire | undrafted, at BYU | `BYU` | the slot a breaker could sell when the product shipped |
| LeBron, 2025-26 Topps Chrome | Lakers | `Lakers` | the card is printed Lakers and is handed to the Lakers buyer |
| Warren Moon, vintage | Houston Oilers | **normalize to Titans** | the franchise no longer names a buyable slot — see below |

Note the Dybantsa and LeBron rows are the *same* rule, not a special case for
college sets: in both, the printed team is the team at print time, and that is
the slot the card lands in. The Warren Moon row is the genuine exception, and
it is an exception about the *slot* rather than the player — a relocated
franchise's old name is not a slot anyone sells, so the card has nowhere to
land and must be repointed. A transferred player's old team is still a live
slot, so nothing moves.

**One consequence to watch.** The `no_defunct_franchise_in_slot` invariant has a
budget of 0, which is correct while every product in the catalog is a 2024+
release. Onboard a genuinely vintage product and it would start flagging
legitimately-printed franchise names. At that point the invariant needs scoping
to the product's release year rather than relaxing its budget.

### What external verification *did* confirm

- **All ten franchise lineages correct**, including the one I flagged:
  Baltimore Colts → **Indianapolis**, not the Ravens. The Colts relocated in
  1984; the Ravens are the relocated Browns, and the 1996 settlement left the
  Browns' name and history in Cleveland. Two different franchises.
- **"Athletics" with no city is correct** for 2026. The club is explicit about
  it. Caveat worth knowing: eBay/marketplace titles still say "Oakland
  Athletics", so resale metadata is not a safe normalization source.
- **MLB data is the cleanest sport** — every spot-check correct, including the
  three that looked suspicious (Murakami → White Sox, Okamoto → Blue Jays,
  Imai → Astros are all real 2026 signings).
- **Phoenix Coyotes → Utah is NOT a clean lineage** and I was right to leave it:
  the NHL made the Coyotes *inactive* in 2024 and granted Utah a **new**
  franchise; Meruelo kept the Coyotes' name, history and IP. Mapping them is a
  product decision, not a factual correction.

### Merge directions that would lose data if done naively

In three accent pairs the **wrong** spelling holds the valuable row, so
"keep the accented one" is the wrong rule:

| Keep | Drop | Trap |
|---|---|---|
| Jesús Made | Jesus Made | the **unaccented** row holds `prospect_rank = 1` |
| Luis Peña | Luis Pena | the **unaccented** row holds `prospect_rank = 16` |
| Nikola Jokić | Nikola Jokic | the **unaccented** row holds the higher EV ($747 vs $325) |

Also: `Egor Dёmin` contains a **Cyrillic ё (U+0451)** spliced into a Latin
name — definitively corruption, and invisible to any Latin-only accent fold.

### Prospect ranks are one full revision stale

`prospect_rank_updated_at = 2026-06-14` on every ranked row; MLB Pipeline has
since published a complete post-Draft refresh. **Jesús Made at #1 is confirmed
correct.** But Franklin Arias is ranked 10 here and 3 at Pipeline, and **Colt
Emerson has graduated to MLB and should carry no rank at all**.

I did **not** edit any rank. The verification could only read Pipeline's top 10
(the full list is JS-rendered), and `prospect_rank_enabled` is ON and feeds
pricing — hand-editing from a partial read is exactly the kind of guess that
started this whole audit. It needs a proper re-import.

---

## The QA point, which outlasts this cleanup

Every defect above was silent. Nothing failed, nothing logged, nothing alerted
— a user just saw a wrong number. The guards added today
([lib/checklist-aggregates.ts](../../lib/checklist-aggregates.ts), 57 regression
cases in [scripts/verify-name-guards.ts](../../scripts/verify-name-guards.ts),
and `deriveEvLegs`) close the specific holes we hit.

The general lesson is that **these are invariants, and invariants should be
asserted continuously rather than discovered during an audit.** Candidates,
each of which would have caught something today in seconds:

| Invariant | Would have caught |
|---|---|
| `ev_low <= ev_mid <= ev_high` | Curry at $461,436 |
| no duplicate `(pp, variant_name, card_number, card_id)` | 34,200 excess rows |
| every `players.team` on a slot-eligible row is a current franchise | the Oilers/Redskins phantom slots |
| no two players normalize to the same name within a sport | all 115 duplicate identities |
| `hobby_autos_per_case` set on every active product | PYP silently dead since launch |
| every paginated `.range()` has a sibling `.order()` | the duplicates, at source |

A nightly job asserting these and writing failures to `cron_run_log` is a
smaller change than any single fix in this document.

---

## A second, separate bug: `number-only` binds every parallel to one CH card

Found 2026-11-30 while verifying the dedupe key, by the peer session that had
been assigned the `.order()` task. Verified independently here, with two of its
numbers corrected. **It is not a dedupe target and the dedupe cannot fix any of
it** — recorded so the two problems stop being quoted as one.

### Where the "36,209 excess" figure actually comes from

BACKLOG quotes 36,209 excess variants / "13% of CH-bound variants". That number
conflates two unrelated defects:

| Key | Excess | What it measures |
|---|---|---|
| `(pp, cardhedger_card_id)` | 36,209 | CH-bound rows only |
| `(pp, name, number, card_id, print_run)` | 28,748 | CH-bound rows only — the dedupe |
| **remainder** | **7,461** | not duplicates at all |

The 7,461 remainder is **genuinely distinct parallels sharing one CH card id**.
Comparing 36,209 against the headline 31,740 is apples-to-oranges — 31,740 is
computed over *all* rows and includes the NULL-`card_id` duplicates on OPC,
Sapphire and Donruss, which no CH-bound count can see.

### The mis-binding, measured

Entirely inside **2025 Panini Donruss Football** (`is_active = false`):

- 1,432 groups share a `cardhedger_card_id`; 11,455 rows involved
- **10,023 excess under the narrow key** — i.e. the mis-binding is larger than
  the whole remainder above, because the dedupe also removes rows from these
  same groups
- 1,342 groups hold **distinct `variant_name`s**; 1,151 hold distinct `print_run`s
- 11,120 rows matched `number-only` @ 0.85, **plus 155 `exact-variant` @ 0.98** —
  so a fix scoped only to `number-only` leaves 155 rows behind
- `hobby_odds` is **null on all 11,455**, because Panini publishes no odds

Every other product has **0** groups with distinct variant names on a shared
card id, so their shared-card-id rows are ordinary duplicates the dedupe
handles. **No active product is affected.**

### Why it moves money

`number-only` binds on card number alone. Donruss #358 has 26 parallels, so all
26 got bound to whichever single CH card carries number 358. With `hobby_odds`
null, `lib/pricing-refresh.ts` falls back to the sets-weighted average, and that
one CH price is counted 26 times into the player's EV.

**Two bugs are stacked on the same rows, and they split cleanly.** Armand Membou
(#358) has 52 rows = 26 distinct parallels × 2. The dedupe removes the ×2 and
takes him 52 → 26. The surviving 26 is purely the matcher bug:

```
Rated Rookies Press Proof Gold Die-Cut   (numbered)  ─┐
Rated Rookies Press Proof Silver                      ├─ all one CH card id,
Rated Rookies Jersey Number                           │  all one price
Optic Rated Rookies Preview Purple       (numbered)  ─┘
```

A Press Proof Gold Die-Cut and a base Jersey Number card are not worth the same
thing, and 9 distinct print runs on that one card id say so.

### Not urgent, and deliberately not fixed here

Donruss Football is `is_active = false`, so it serves no consumer pricing today.
It becomes wrong the moment anyone activates it — which makes it a **gate on
activating that product**, not a live incident. The fix is in the matcher
(`number-only` should not bind when the set has multiple parallels on one card
number), not in any dedupe, and it wants its own branch: two writers on
`player_product_variants` is how the duplicates were created in the first place.
