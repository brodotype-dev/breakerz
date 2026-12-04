# Changelog fragments

`CHANGELOG.md` was the single worst merge-conflict source in this repo. Every
session is told to update it, every entry goes at the top of the same file, so
every pair of parallel branches conflicted on it — on 2026-12-03, all 8 live
branches touched it and no two could merge without a hand fix.

So branches no longer edit `CHANGELOG.md`. Each one drops a fragment here, and
the fragments are folded into the changelog in one commit at merge time.

## Writing one

One file per branch, named after the branch:

    docs/changelog/fix-hide-unpriceable-jumbo-view.md

Hold the whole entry, heading included, in the same voice as `CHANGELOG.md`
— what changed, why, and the technical notes worth keeping. Do not write
`(latest)`; `changelog:collate` places that marker.

```markdown
## 2026-12-03 — Jumbo view hidden where it could never price

`lib/engine.ts` has no jumbo pool for products without `jumbo_case_cost`, so
the Jumbo toggle rendered a board of zeroes...
```

## Folding them in

```bash
npm run changelog:collate          # preview
npm run changelog:collate -- --write
```

Newest-first order is kept, the `(latest)` marker moves to the newest entry,
and each folded fragment is deleted. Run it when a batch of branches lands —
one changelog commit, no conflict.

Two files never conflict, so the convention costs a filename and removes the
problem outright.
