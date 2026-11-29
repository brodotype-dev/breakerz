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

**The key is deliberately the strictest of the three available**, and this is a
judgement call worth understanding:

| Key | Excess rows | What the extra rows are |
|---|---|---|
| `(pp, variant_name, card_number)` | 40,189 | includes same name+number against **different** CH cards — the Murakami collision class, genuinely distinct cards |
| `(pp, cardhedger_card_id)` | 36,209 | includes **26 distinct parallels sharing one CH card** — a real mis-binding, but not a duplicate |
| **`(pp, name, number, card_id)`** | **34,200** | identical in every meaningful field — unambiguously the same row twice |

Using a looser key would delete rows that are not duplicates. The ~6,000-row
gap between the keys is a **separate defect** (parallels bound to the wrong CH
card) and needs its own decision, not a silent deletion tonight.

---

## Expected future state

EV moves for 595 slot-eligible players across 3 active products. Direction is
**not** assumed — a subagent is computing the per-product before/after
independently, because a systematic one-way shift would mean our prices have
been *biased* rather than merely noisy, and that is a different and worse
finding than "some numbers were off".

Verification deliberately delegated rather than self-reported: the agent that
proposes a change is the wrong one to confirm it.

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
