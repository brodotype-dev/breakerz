## 2026-12-03 — Fleet reporting for ~20 parallel sessions, and what it got wrong

With ~20 Claude sessions pushing to one squash-merged repo the branch list
stopped carrying information: 269 local branches, 18 worktrees, 8.5 GB, and
`git` reporting nearly all of it as unmerged. Squash-merge erases a branch's own
commits, so a branch that shipped still reads as "ahead" of `main` forever and
`git branch --merged` never sees that it landed.

### What is reliable

Branch **landedness against a merged PR list** is solid, and it is what the
destructive path keys off. 217 of 269 branches had a merged PR with nothing of
their own left; they were deleted (local refs only, no remote branch touched).
Branches now stand at 52.

The **changelog-fragment convention** below is solid, because it removes a
conflict structurally rather than detecting one.

### What is not reliable, and the two claims this entry retracts

Deciding whether an individual *commit* landed in a squash-merged base is
genuinely unreliable, and the first version of this tool asserted it anyway.
It compared commit subjects against `main`'s history. Squash-merge replaces a
branch's commits with one commit titled after the PR, so any commit whose
subject differs from that title looks unlanded forever.

That produced a false headline — 32 "orphaned" branches holding stranded work,
and specifically `fix: "Ask vs value" was showing its own opposite` reported as
a consumer bug fix that looked shipped and was missing from `main`. **It was in
`main` the whole time**: `components/breakiq/AnalysisResultPanel.tsx` defines
`askVsValuePct` at line 57. It squash-merged in PR #289 under the title
"refactor: bring the consumer UI up to the 2026-09-15 design handoff".

`landedByContent()` now reverse-applies each commit's per-file patch against a
scratch index holding `main`'s tree, skipping churn files (CHANGELOG, lockfile).
That cuts the count from 32 to 26. **26 is still not the truth** — a
file-by-file content audit of the same branches puts it near 1. Reverse-apply
over-reports when `main` later rewrote the same lines; a content audit
under-reports a partial landing. Three methods, three answers, same 32 branches.

So the class is labelled a review signal with the diff command to check it, not
a verdict, and nothing destructive keys off it.

The **conflict map and merge order** inherited the same error, and an earlier
draft of this entry called them the reliable part. They were drawn from the
`orphaned` class, so they reported file overlap between branches whose work had
already shipped — `refactor/supabase-generated-types` ×
`claude/eslint-backlog-94a2d3` at 16 shared files, `claude/ui-design-review-d98027`
× that same branch at 13, presented as three branches that could not land in
arbitrary order. All three had merged the day before (PRs #287, #288, #289).
There was no queue.

The queue is now built from the PR state directly — an open PR at any age, plus
an unlanded branch with no PR committed inside the activity window — and never
from `orphaned`. An open PR is live however old it is, which is why this does
not reuse the `active` recency cut-off. On the same repo state the map drops
from three sequencing constraints to one real one: the two live branches both
edit `CLAUDE.md`.

### What this says about the premise

The exercise started from the assumption that parallel sessions were colliding
and needed sequencing. Measured, they were not. The branch list had become
unreadable, which is a different problem and the one the prune fixes.

### [scripts/fleet.ts](../../scripts/fleet.ts)

`npm run fleet` — five branch classes, the conflict map, the merge order.
`--json` for a coordinator session. `--prune` refuses to run without the PR
list rather than guessing, and never touches a branch holding unlanded commits,
one checked out in a worktree, or one whose PR was closed unmerged.

It does **not** remove worktrees, even clean ones whose branch has landed: all
three that looked stale by every git signal were the working directory of a live
session. git cannot see sessions, so removal sits behind `--worktrees`.

### Changelog fragments

`CHANGELOG.md` was the worst conflict source in the repo — every session is told
to update it, every entry goes at the top of one file, so all 8 live branches
touched it and no two could merge cleanly. Branches now drop a fragment in
[docs/changelog/](../changelog/README.md) and `npm run changelog:collate` folds
them in one commit, moving the `(latest)` marker. This entry shipped that way.
