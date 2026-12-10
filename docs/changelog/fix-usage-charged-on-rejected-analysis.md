## 2026-12-05 — a rejected request no longer costs the caller an analysis

`checkAndIncrementUsage` did both halves of its name in one call, made at the
top of each metered route **before the payload was even validated**. So a
request that was about to be refused still spent one of the caller's analyses:

| route | charged before |
|---|---|
| `POST /api/analysis` | five payload rejections (legacy shape, missing `productId`, no team or player, missing `askPrice`, zero cases), the unpriceable-mix 400 that shipped in #299, and anything `runBreakAnalysis` threw |
| `POST /api/card-lookup` | every validation branch of all three actions, the 404, and the catch-all 500 |
| `POST /api/my-breaks` | its post-gate failures only — it already validated first |

The worst of these is the newest: #299 added a 400 for a mix we cannot fully
value, so the one request we deliberately refuse was also the one the caller
paid for.

### The split

[lib/usage.ts](../../lib/usage.ts) now exports two functions instead of one:

- **`checkUsage(userId)`** — reads the plan and decides, writing nothing. On an
  allowed metered request it returns `charge: { userId, used }`.
- **`consumeUsage(result)`** — performs the single write, and is a no-op when
  `charge` is absent, which covers every unmetered case (private-beta
  unlimited, admin/contributor, and any refusal).

`used` rides along from the check rather than being re-read, so the pair costs
the same two queries the combined call did. The order each route now follows is
`checkUsage` up front — a user over their limit still gets a 403 before any
work happens — then `consumeUsage` once the response is a real one.

Placement per route: `/api/analysis` charges after `runBreakAnalysis` returns
**and** after the unpriceable-mix 400; `/api/my-breaks` after the insert
succeeds; `/api/card-lookup` on each of its three success returns, with two
deliberate exclusions — the cert player/year **mismatch** reply (a 200, but it
carries no price and exists to tell the caller to re-enter the cert, so billing
it would double-charge one lookup) and a cert lookup that resolved nothing at
all, where PSA was down *and* the CardHedger cert lookup came back empty.

### Scope, honestly

`feature_flags.private_beta_unlimited` has been **ON since 2026-06-22**, and
`checkUsage` short-circuits before any plan logic while it is. So nothing has
been metered in production for five months, and this is not a repair of
ongoing overcharging — prod holds 6 profiles, 3 of them admin/contributor rows
that are never metered, and exactly one user has a non-zero count (3 of 5).
Whether any of those three was a rejected request is no longer knowable. The
fix matters for when that flag flips off.

The read-then-write is still not atomic, as it never was: two requests racing
inside one user's session can lose a count. Unchanged here; it would need a
Postgres-side increment.

### Verification

Because the flag disables metering in the only database available, the counter
itself could not be exercised — stated rather than glossed. What was checked,
against the running app, is that every branch still behaves:

- all five `/api/analysis` payload rejections still 400 with their original messages
- the unpriceable-mix rejection still 400s (`jumbo: 2` on `2026 Bowman Baseball`
  → "No pricing data for Jumbo … $1,403 of the configured cases cannot be valued")
- a bad team still 500s through the catch — now uncharged
- the success path still returns a verdict (`hobby: 1`, Arizona Diamondbacks → `PASS`)
- all four `/api/card-lookup` validation branches and both `/api/my-breaks`
  validation branches return exactly as before
- no server errors

`npx tsc --noEmit` exits 0. `npm run lint` is 18 warnings / 0 errors, unchanged
from `main`. `npm run verify:formats` passes.
