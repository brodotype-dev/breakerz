# Data semantics — rules for working with BreakIQ's data

**Read this before any checklist import, variant hydrate, re-match, player merge,
team edit or bulk data change.** Then run the harness:

```bash
npm run verify:data
```

It also runs itself. `/api/cron/verify-invariants` fires nightly at 07:15 UTC —
after the pricing fan-out settles — and emails `ALERT_NOTIFY_EMAILS` (falling
back to `BREAK_FEED_NOTIFY_EMAILS`) only when an invariant goes **over** budget.
An invariant sitting *at* budget is known debt, and mailing known debt nightly
trains the recipient to filter the channel. A clean run is silent.

Running it by hand is still the right move straight after a data change, because
the cron will not tell you for up to 24 hours. From a worktree the script exits
2 with a message: `SUPABASE_SERVICE_ROLE_KEY` is blank there, so run it from
`~/Documents/GitHub/breakerz`.

**Seventeen invariants, each on a ratchet budget — nine on data, four on security posture, three on onboarding completeness, one on lifecycle.** Over budget fails the run; at or
under passes but still prints as `debt`. Lowering a budget after a fix is part
of the fix. The one worth understanding is `no_overnight_ev_collapse`, the only
one that reads history: it counts players whose EV more than halved overnight,
because a *single* large drop is often a correction while a *batch* means a run
wrote numbers it never finished computing. Back-tested over 76 days of
`player_product_ev_snapshots`, it would have alerted on six separate nights
(154, 103, 77, 61, 47, 39 players) of which exactly one was ever noticed.

**Corruption vs incompletion.** The invariants split into two jobs. Most catch a
*corruption* — a value that is wrong. Three catch an *incompletion*: a product
that stopped partway through onboarding and still renders prices.
`live_product_has_ch_bindings`, `active_pre_release_has_baseline` and
`pricing_not_stale` are the second kind, and each is **scoped by
`lifecycle_status`, not by `is_active`**. That distinction is the whole design:
a `pre_release` product legitimately has no CardHedger data — synthesis from
`pre_release_base_ev` is its pricing path — and it skips the daily pricing
crons, so a check written against `is_active` alone would fire on it wrongly and
teach everyone to ignore the channel.

**Ratchet hygiene: a budget above the true count is a free slot.** The harness
fires only when `violations > budget`, so slack is not a safety margin — it is a
hole a *new* defect can fall into unseen. `live_product_has_ch_bindings` sat at
budget 2 with 1 real violation, and that one spare slot is exactly where
`2026 Bowman Sapphire Baseball` lived for six months. After fixing a violation,
lower the budget in the same change.

Two cases to keep apart, because one must NOT be tightened:

- **Accepted debt** — a real, known, owned violation. Lower the budget to the
  true count and name the owner and the exit in the `note`
  (`live_product_has_ch_bindings` → O-Pee-Chee / CardHedger;
  `no_truncate_granted_to_client` → the hygiene revokes). These need
  **re-tightening when the owner clears**, or the slot silently reopens.
- **A detection threshold** — a budget set above normal churn so the check only
  fires on a batch. `no_overnight_ev_collapse` is 25 against ~10 of observed
  daily churn. Ratcheting it to the current count would page on every ordinary
  night. Its note says so explicitly; believe the note.

And prefer removing the violation's *cause* from an invariant's scope over
raising its budget. `pricing_not_stale` reached budget 0 not by accepting
O-Pee-Chee but by observing that a product with no CardHedger bindings cannot
be priced at all, so its never-priced state is already counted by
`live_product_has_ch_bindings` — one defect was raising two alerts, and the
second was spending the budget that protects everything else. A budget of 0
needs no future re-tightening, which makes it strictly safer than a pinned one.

**Which rules are enforced, and which are only written down.** Rules 2, 4 and 6
are asserted by the data invariants. Rules 7 and 8 are asserted by the four
security invariants added 2026-12-01 — `no_truncate_granted_to_client`,
`no_unprotected_public_table`, `no_permissive_insert_policy`,
`no_client_writable_billing_cols`. Rules 1, 3 and 5 are **judgement, not
checkable**: nothing can tell you a player's team is wrong for the product's
release date, or that a cron keyed on staleness will not repair fresh bad data.
Those three depend on whoever is reading this.

Every rule below was established by a real defect or a real decision, and each
says *why* — because the failure mode in all of them was the same: the data
looked fine, nothing errored, and a user saw a wrong number. None of these are
inferable from the schema, which is why they are written down.

Enforcement, where enforcement is possible, lives in the `check_data_invariants()`
Postgres function and the script above. A rule with no invariant is a rule that
depends on whoever is reading this.

---

1. **`players.team` is the team as of the product's RELEASE DATE, not the player's
   current team.** (Kyle, 2026-12-01, on AJ Dybantsa: `BYU`, "because he was still
   undrafted at the time the product was released.") In a break, cards are handed
   out by the team **printed on the card**, so the printed team is the slot the
   card lands in. Repointing a transferred player to his current club sends his EV
   to a slot that will never receive his card. This covers college/NIL sets and
   ordinary transfers identically — it is one rule, not a special case.

   **The one exception is about the slot, not the player:** a *relocated* franchise's
   old name ("Houston Oilers") is not a slot anybody sells, so those cards have
   nowhere to land and must be repointed to the current franchise. A *transferred*
   player's old team is still a live slot, so nothing moves. The test is whether
   the old label still names a buyable slot.

   Consequence: `no_defunct_franchise_in_slot` has a budget of 0, which holds only
   because every product in the catalog is a 2024+ release. Onboard a genuinely
   vintage product and that invariant must be scoped to the product's release year
   rather than have its budget relaxed.

2. **`print_run` is load-bearing in any variant identity key.** Omit it and
   `GROUP BY`'s NULL-equality folds a base card into its own `/50` and `/199`
   parallels — 2,460 real O-Pee-Chee rows. The identity key is
   `(player_product_id, variant_name, card_number, cardhedger_card_id, print_run)`,
   enforced by a `UNIQUE NULLS NOT DISTINCT` index. A plain `UNIQUE` does not work:
   it treats NULLs as distinct, and every unmatched OPC row has two NULLs in the key.

3. **The checklist importer's key must NOT include `cardhedger_card_id`**, even
   though the DB index does. The importer always writes that column as null, so a
   key containing it stops recognizing a row once a CH match pass annotates it —
   which clones every matched variant on the next import (measured: 36,970 of
   36,970 rows on one product). The importer's identity is the physical card; the
   card id is a later annotation.

4. **Never substitute a multiplier for an observed price — clamp to the centre.**
   `deriveEvLegs()` in [lib/cardhedger.ts](lib/cardhedger.ts) is the single
   assembly site for `ev_low <= ev_mid <= ev_high`. Substituting `2.5 x mid` for a
   low observed PSA 10 fabricated upward by a median +$111 across 7,641 cards;
   the symmetric `0.35 x mid` on the low leg turned an observed raw $100 into an
   EV Low of $14. A fabricated *centre* is worse than either wing and is not
   caught by leg ordering — 113 rows in `ch_price_cache` carry a psa9 more than
   20x both wings, one of which was 15.3% of a case on a single player.

5. **A staleness-keyed cron cannot repair freshly-written wrong data.**
   `/api/cron/refresh-pricing` selects products whose cache is >22h old, so right
   after a bad nightly run it reports `"all products fresh, nothing to do"` and
   the wrong numbers stay served. Drive `/api/admin/refresh-product-pricing`
   per product for a repair; the cron is for staleness, not correctness.

6. **A duplicate only cancels out of a sets-weighted average if it is uniform
   across that player's variants.** It never is. `evMid = Σ(variantEV × sets)/Σ sets`,
   so a duplicated cheap `Base` drags a player's mean down and then takes weight
   from every other player in the break through
   `slotCost = breakCost × (playerWeight / Σ playerWeights)`.

7. **RLS is not the whole gate, and the linter only checks RLS.** Rows and
   columns are two separate permissions, and one of them is unlinted:

   * **RLS decides which ROWS. Grants decide which COLUMNS.** `profiles` had
     correct RLS, a correct policy (`USING (auth.uid() = id)`), a clean linter
     report — and a live paywall bypass, because `UPDATE` was granted on all 29
     columns including `subscription_plan` and `analyses_used`. Any logged-in
     user could `update({ subscription_plan: 'pro' })` from devtools, since the
     anon key ships in the browser bundle. Verified by impersonation in a
     rolled-back transaction, 2026-12-01. **When a table holds a column users
     must not write, grant `UPDATE (col, col, …)`, never table-wide `UPDATE`.**

   * **RLS does not cover `TRUNCATE` at all.** Row policies apply to SELECT,
     INSERT, UPDATE and DELETE. Tested as `anon` on a table with RLS enabled
     and no permissive policy: `DELETE` removed 0 rows (RLS held), and
     `TRUNCATE` emptied all 297 (rolled back). So "RLS denies it anyway" is
     true for DML and false for `TRUNCATE` — the one privilege with no backstop.
     PostgREST exposes no TRUNCATE verb, so the public anon key cannot reach it
     today, which makes this latent rather than live. **`TRUNCATE`,
     `REFERENCES` and `TRIGGER` should never be granted to `anon` or
     `authenticated`; PostgREST never uses them.**

   The practical consequence: `get_advisors('security')` returning clean is
   evidence about RLS, not about exposure. Audit grants separately —
   `information_schema.role_column_grants` is the one that would have caught
   the `profiles` bug, and it is not what the linter reads.

8. **A permissive policy must be re-justified whenever its write path moves.**
   `waitlist` carried `INSERT ... WITH CHECK (true)` for `public` plus an `anon`
   INSERT grant, dating from a design where the browser inserted directly. The
   write later moved to `/api/waitlist`, which uses the service role — and the
   permission stayed behind.

   Because `status` and `invite_code` are ordinary columns, an anonymous visitor
   could insert their own **pre-approved** row with a chosen code, then walk
   through `/auth/signup?code=…`: `app/auth/callback/route.ts` checks exactly
   `.eq('invite_code', code)` then `status === 'approved'`. Verified as `anon` in
   a rolled-back transaction — insert accepted, gate would pass. A self-service
   bypass of the entire private beta.

   The fix was a **deletion, not a narrowing**, which is the tell: nothing in the
   codebase used the policy or the grant, so removing them changed no behaviour
   and keeping them was the whole vulnerability. **When a write moves
   server-side, delete the client permission in the same change** — a policy
   nothing needs is not inert, it is unreviewed attack surface.

   Corollary learned the hard way in the same session: I preserved that grant one
   migration earlier because a policy existed for it. **Infer requirements from
   the code, never from the schema** — `grep` for the writer and check which
   client it uses.