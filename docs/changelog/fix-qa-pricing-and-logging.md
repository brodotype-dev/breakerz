## 2026-12-22 — Max Pay agrees with the verdict, and three silent failures from the QA pass

**Max Pay was above our own PASS line.** It was a free-standing 1.5x model
value, while `runBreakAnalysis` turns to PASS above model x the lifecycle markup
(1.20 live). Paying exactly our Max Pay was a PASS. `maxPayFor(model, markup)` in
[lib/engine.ts](../../lib/engine.ts) now derives the ceiling from the verdict, so
Max Pay drops 20% on live products (1.5x to 1.2x). It uses the flat markup, not
the per-slot compressed one, because the verdict does. Consequence worth knowing:
on compressed products most small teams now show a Market Price above Max Pay
(25 of 30 on 2026 Bowman Baseball, estimated from cached EVs; 14 of 30 before).
That was already the verdict; the table now says so. The unread `maxPay` field on
`PlayerWithPricing` / `TeamSlot` is gone.

**"Log this break" reset the mix to one case** and dropped standalone player
slots. The form's format reset fires on mount and again when products load, so it
overwrote the carried-over mix. `startingCases()` in
[lib/break-form-cases.ts](../../lib/break-form-cases.ts) re-supplies it, and the
link now carries `players=`.

**My Chase never showed a price.** `pricing_cache` embeds one-to-one, so reading
it as an array was always undefined. The follow-up named in the code comment.

**The nightly invariant check had not completed since 2026-12-02.** It outgrew
PostgREST's 8s statement timeout (14.1s measured). Migration
`20261222120000_invariants_statement_timeout.sql` gives the function 45s, and the
cron now emails when the check itself fails instead of only logging it. Any later
migration that redefines `check_data_invariants()` must restate the timeout.

New: `npm run verify:buy-ceiling` covers Max Pay and the starting case mix.

Data, not code: after-market hobby case costs were set in prod on 2026-12-21 for
2025 Topps Chrome Football ($5,099.95), 2025-26 Topps Chrome Basketball
($21,666.62), Topps Motif Basketball ($9,133.28), all three now WaxStat-linked,
and Topps Cosmic Chrome Basketball ($10,400, manual).
