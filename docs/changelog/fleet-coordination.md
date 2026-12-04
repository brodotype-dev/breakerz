## 2026-12-03 — Fleet coordination: tell landed branches from stranded work

With ~20 Claude sessions pushing to one squash-merged repo, the branch list
stopped meaning anything. 267 local branches, 18 worktrees, 8.6 GB, and `git`
reporting almost all of it as unmerged work — because squash-merge erases a
branch's own commits, so a landed branch reads as "ahead" forever and
`git branch --merged` cannot see that it shipped.

### What the noise was hiding

Classifying every branch against the GitHub PR list rather than against git
history found the case that actually costs something: **32 branches carry
commits pushed *after* their PR merged**, so those commits belong to no open PR
and land nowhere. `claude/ui-design-review-d98027` had 15 of them, including
`fix: "Ask vs value" was showing its own opposite` — a consumer bug fix that
looks shipped and is not in `main`. `fix/player-name-guards` had 13,
`refactor/supabase-generated-types` 10, `audit-rls` 8.

Of 267 branches: 32 orphaned, 2 active, 3 dormant, 2 abandoned (PR closed
unmerged — a decision, never auto-deleted), and 228 fully landed.

### [scripts/fleet.ts](../../scripts/fleet.ts)

`npm run fleet` reports the five classes, a conflict map of which live branches
edit the same files, and a merge order. GitHub is the source of truth for what
merged — git alone cannot tell you — so `--prune` refuses to run without the PR
list rather than guessing. It deletes only branches a merged PR accounts for
with nothing of their own left, never one holding unlanded commits, one checked
out in a worktree, one whose PR was closed unmerged, or a dirty worktree.
`--json` is the same data for a coordinator session to read.

Merge order is widest-blast-radius first: rebasing a narrow branch onto a wide
one is cheap and the reverse is not. The map showed why the queue was stuck —
`refactor/supabase-generated-types` and `claude/eslint-backlog-94a2d3` share 16
files, and `claude/ui-design-review-d98027` shares 13 with the same branch.

### Changelog fragments

`CHANGELOG.md` was the worst conflict source in the repo: every session is told
to update it, every entry goes at the top of one file, so all 8 live branches
touched it and no two could merge cleanly. Branches now drop a fragment in
[docs/changelog/](../changelog/README.md) and `npm run changelog:collate` folds
them in one commit, moving the `(latest)` marker. Two files never conflict.
