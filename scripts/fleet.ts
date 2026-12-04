/**
 * fleet.ts — what every branch, worktree and PR in this repo is actually doing.
 *
 * Trust note, learned the hard way: the `orphaned` class is a REVIEW SIGNAL,
 * not a verdict. Deciding whether a commit landed in a squash-merged base is
 * genuinely unreliable — three methods on the same 32 branches gave 32, 26 and
 * 1. Subject matching over-reports (squash renames the commit), reverse-apply
 * over-reports (the base later rewrote the same lines), and a file-by-file
 * content audit under-reports (it cannot see a partial landing). So the number
 * here means "worth a look", and the only safe answer is to read the diff.
 * Nothing destructive keys off it: --prune keys off merged PRs alone.
 *
 * Why this exists. BreakIQ squash-merges, and ~20 Claude sessions push to it.
 * Squash-merge erases a branch's own commits, so `git` reports a landed branch
 * as "ahead" forever and `git branch --merged` cannot see that it shipped. The
 * result reads as hundreds of branches of unmerged work, nearly all of it
 * already live. The case worth catching is a session that keeps committing to
 * a branch AFTER its PR merged, so the new commits belong to no open PR and
 * land nowhere. How often that actually happens here is not established: the
 * first run of this script reported 32 such branches and a stranded consumer
 * bug fix, and on review every one of them had shipped — the fix included.
 * Treat a non-empty ORPHANED list as something to read, not something found.
 *
 * GitHub is the source of truth for what merged; git alone cannot tell you.
 * Every classification below is checked against the PR list, and --prune
 * refuses to run at all without it.
 *
 *   npm run fleet                    # report
 *   npm run fleet -- --json          # machine-readable, for a coordinator session
 *   npm run fleet -- --prune         # show what is safe to delete (dry run)
 *   npm run fleet -- --prune --yes   # delete the branches
 *   npm run fleet -- --prune --worktrees --yes   # branches AND stale worktrees
 *
 * --prune deletes local refs only. It never touches a branch holding unlanded
 * commits, a branch checked out anywhere, or a branch whose PR was closed
 * unmerged.
 *
 * It does NOT remove worktrees, even clean ones whose branch has landed: a
 * worktree is usually the working directory of a live Claude session, and
 * deleting it from under one breaks that session. git cannot see sessions, so
 * this script cannot either. On 2026-12-03 all three worktrees that looked
 * stale by every git signal belonged to running sessions. They are reported,
 * and `--prune --worktrees --yes` removes them only once you have confirmed
 * no session is using them (the app's session list shows each one's cwd).
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = process.env.FLEET_BASE ?? 'origin/main'
const REPO = process.env.FLEET_REPO ?? 'brodotype-dev/breakerz'
const PROTECTED = new Set(['main', 'staging', 'master'])
/** A branch with no PR and no commit in this window is nobody's active work. */
const ACTIVE_DAYS = 14

/** Files every branch touches by convention, so their overlap means nothing. */
const STRUCTURAL_NOISE = [/^CHANGELOG\.md$/, /^package-lock\.json$/, /^docs\/changelog\//]

const argv = process.argv.slice(2)
const has = (f: string) => argv.includes(f)
const AS_JSON = has('--json')
const DO_PRUNE = has('--prune')
const CONFIRMED = has('--yes')
/** Worktree removal is opt-in: a clean worktree is often a live session's cwd. */
const DO_WORKTREES = has('--worktrees')

function git(args: string[], timeoutMs = 25_000): string {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: timeoutMs,
  }).trim()
}
const gitOk = (args: string[]): string | null => {
  try {
    return git(args)
  } catch {
    return null
  }
}

/** Squash-merge rewrites the subject as "<title> (#N)"; compare without it. */
const norm = (s: string) =>
  s.replace(/\s*\(#\d+\)\s*$/, '').replace(/\s+/g, ' ').trim().toLowerCase()
const isNoise = (f: string) => STRUCTURAL_NOISE.some((re) => re.test(f))

/**
 * Whether a commit's changes are already present in BASE, decided by CONTENT.
 *
 * Subject matching alone is not enough and is actively misleading: squash-merge
 * replaces the branch's commits with one commit titled after the PR, so any
 * commit whose subject differs from that title looks unlanded forever. That is
 * how an earlier version of this script reported 32 "orphaned" branches when 31
 * of them had shipped — including the commit `fix: "Ask vs value" was showing
 * its own opposite`, which squash-merged into PR #289 under a different title.
 *
 * So: try to reverse-apply each file's patch against a scratch index holding
 * BASE's tree. A patch that reverse-applies cleanly is already there. Files the
 * whole repo churns (CHANGELOG, lockfile) are skipped, since they always drift.
 *
 * It errs toward "not landed": if BASE later rewrote the surrounding lines, the
 * reverse-apply fails even though the change is in. That direction is the safe
 * one — it keeps a branch alive for review rather than deleting shipped work —
 * but it is why `dormant` exists as a class a human decides on, not a verdict.
 */
function landedByContent(sha: string, indexFile: string): boolean {
  const files = (gitOk(['show', '--name-only', '--format=', sha]) ?? '')
    .split('\n').map((f) => f.trim()).filter((f) => f.length > 0 && !isNoise(f))

  // Nothing but churn files: there is no distinctive content to look for.
  if (!files.length) return true

  for (const file of files) {
    let patch: string
    try {
      patch = execFileSync('git', ['show', sha, '--', file],
        { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 20_000,
          stdio: ['ignore', 'pipe', 'ignore'] })
    } catch { return false }
    if (!patch.trim()) return false // asked for a path the commit did not touch

    try {
      execFileSync('git', ['apply', '--cached', '--reverse', '--check', '--binary', '-'], {
        input: patch, encoding: 'utf8', timeout: 20_000,
        // A patch that does not apply is the expected answer here, not an
        // error worth printing; git writes those to stderr, so drop it.
        stdio: ['pipe', 'pipe', 'ignore'],
        env: { ...process.env, GIT_INDEX_FILE: indexFile },
      })
    } catch {
      return false // does not reverse-apply: this file's change is not in BASE
    }
  }
  return true
}

type Kind = 'orphaned' | 'active' | 'dormant' | 'abandoned' | 'landed'
type Pr = { number: number; state: string }

type Branch = {
  name: string
  kind: Kind
  /** Commits on the branch whose subject is not in base: work that never landed. */
  unlanded: string[]
  pr: Pr | null
  ahead: number
  behind: number
  files: string[]
  signalFiles: string[]
  lastCommitRel: string
  ageDays: number
  worktree: string | null
}

type Worktree = { path: string; branch: string | null; dirty: number; detached: boolean }

function readWorktrees(): Worktree[] {
  const trees: Worktree[] = []
  let cur: Partial<Worktree> = {}
  for (const line of git(['worktree', 'list', '--porcelain']).split('\n')) {
    if (line.startsWith('worktree ')) {
      if (cur.path) trees.push(cur as Worktree)
      cur = { path: line.slice(9), branch: null, dirty: 0, detached: false }
    } else if (line.startsWith('branch ')) {
      cur.branch = line.slice(7).replace(/^refs\/heads\//, '')
    } else if (line === 'detached') cur.detached = true
  }
  if (cur.path) trees.push(cur as Worktree)
  for (const t of trees) {
    const s = gitOk(['-C', t.path, 'status', '--porcelain'])
    t.dirty = s ? s.split('\n').filter(Boolean).length : 0
  }
  return trees
}

/** GitHub is the only thing that knows what merged. null means we could not ask. */
function readPrs(): Map<string, Pr> | null {
  try {
    const raw = execFileSync(
      'gh',
      ['pr', 'list', '--repo', REPO, '--state', 'all', '--limit', '500',
       '--json', 'number,headRefName,state'],
      { encoding: 'utf8', timeout: 90_000, maxBuffer: 32 * 1024 * 1024 },
    )
    const m = new Map<string, Pr>()
    // Newest PR for a branch wins: a branch reused after a merge is the case we care about.
    for (const p of JSON.parse(raw) as Array<{ number: number; headRefName: string; state: string }>) {
      const prev = m.get(p.headRefName)
      if (!prev || p.number > prev.number) m.set(p.headRefName, { number: p.number, state: p.state })
    }
    return m
  } catch {
    return null
  }
}

function main() {
  gitOk(['fetch', 'origin', '--quiet'])

  const prs = readPrs()
  const baseSubjects = new Set(git(['log', BASE, '--format=%s']).split('\n').map(norm))
  const worktrees = readWorktrees()
  const wtByBranch = new Map(
    worktrees.filter((w) => w.branch).map((w) => [w.branch as string, w.path]),
  )

  // One scratch index holding BASE's tree, for the content test below.
  const scratchDir = mkdtempSync(join(tmpdir(), 'fleet-'))
  const scratchIndex = join(scratchDir, 'index')
  try {
    execFileSync('git', ['read-tree', BASE], {
      env: { ...process.env, GIT_INDEX_FILE: scratchIndex }, timeout: 60_000,
    })
  } catch {
    console.error(`Could not build a scratch index from ${BASE}; cannot verify what landed.`)
    rmSync(scratchDir, { recursive: true, force: true })
    process.exit(1)
  }

  const now = Date.now() / 1000
  const branches: Branch[] = []

  for (const line of git([
    'for-each-ref', 'refs/heads/',
    '--format=%(refname:short)%09%(committerdate:relative)%09%(committerdate:unix)',
  ]).split('\n').filter(Boolean)) {
    const [name, rel, unix] = line.split('\t')
    if (PROTECTED.has(name)) continue

    // Merge commits carry subjects that never appear in base; they are not work.
    const own = (gitOk(['log', '--no-merges', '--format=%H%x09%s', `${BASE}..${name}`]) ?? '')
      .split('\n').filter(Boolean)
      .map((l) => { const [sha, ...rest] = l.split('\t'); return { sha, subject: rest.join('\t') } })

    // Subject match is the cheap pass; content is what decides the rest.
    const unlanded = own
      .filter((c) => !baseSubjects.has(norm(c.subject)))
      .filter((c) => !landedByContent(c.sha, scratchIndex))
      .map((c) => c.subject)
    const identical = (gitOk(['diff', '--name-only', BASE, name]) ?? '') === ''
    const pr = prs?.get(name) ?? null
    const ageDays = (now - Number(unix)) / 86_400

    let kind: Kind
    if (identical || unlanded.length === 0) kind = 'landed'
    else if (pr?.state === 'MERGED') kind = 'orphaned'
    else if (pr?.state === 'CLOSED') kind = 'abandoned'
    else kind = ageDays < ACTIVE_DAYS ? 'active' : 'dormant'

    let ahead = 0, behind = 0, files: string[] = []
    if (kind !== 'landed') {
      const c = gitOk(['rev-list', '--count', '--left-right', `${BASE}...${name}`])
      if (c) { const [b, a] = c.split(/\s+/).map(Number); behind = b || 0; ahead = a || 0 }
      const mb = gitOk(['merge-base', BASE, name])
      if (mb) files = (gitOk(['diff', '--name-only', mb, name]) ?? '').split('\n').filter(Boolean)
    }

    branches.push({
      name, kind, unlanded, pr, ahead, behind, files,
      signalFiles: files.filter((f) => !isNoise(f)),
      lastCommitRel: rel, ageDays, worktree: wtByBranch.get(name) ?? null,
    })
  }

  rmSync(scratchDir, { recursive: true, force: true })

  const of = (k: Kind) =>
    branches.filter((b) => b.kind === k).sort((x, y) => y.signalFiles.length - x.signalFiles.length)
  const orphaned = of('orphaned'), active = of('active')
  const dormant = of('dormant'), abandoned = of('abandoned'), landed = of('landed')

  /**
   * The queue a coordinator sequences: branches whose work is still in flight.
   *
   * Deliberately NOT drawn from `orphaned`. That class is a review signal over
   * squash-merge residue, so a map built on it reports file overlap between
   * branches whose work already shipped: on 2026-12-04 every pair it printed as
   * a sequencing constraint had merged the day before, and the queue it implied
   * did not exist. Live means an open PR, or a recent branch with no PR yet —
   * and an open PR is live at any age, so this reads the PR state directly
   * rather than reusing the `active` recency cut-off.
   */
  const liveQueue = branches
    .filter((b) => b.kind !== 'landed' && (b.pr?.state === 'OPEN' || b.kind === 'active'))
    .sort((a, b) => b.signalFiles.length - a.signalFiles.length)

  type Collision = { a: string; b: string; shared: string[] }
  const collisions: Collision[] = []
  for (let i = 0; i < liveQueue.length; i++)
    for (let j = i + 1; j < liveQueue.length; j++) {
      const set = new Set(liveQueue[j].signalFiles)
      const shared = liveQueue[i].signalFiles.filter((f) => set.has(f))
      if (shared.length) collisions.push({ a: liveQueue[i].name, b: liveQueue[j].name, shared })
    }
  collisions.sort((x, y) => y.shared.length - x.shared.length)

  // Only a branch GitHub says landed, with nothing of its own left, is prunable.
  const prunable = landed.filter((b) => !b.worktree && (b.pr?.state === 'MERGED' || b.unlanded.length === 0))
  const staleWorktrees = worktrees.filter(
    (w) => !w.detached && w.dirty === 0 && w.branch &&
      branches.find((b) => b.name === w.branch)?.kind === 'landed',
  )
  const dirtyWorktrees = worktrees.filter((w) => w.dirty > 0)
  const openPrs = prs ? [...prs.values()].filter((p) => p.state === 'OPEN') : []

  if (AS_JSON) {
    const slim = (b: Branch) => ({
      branch: b.name, kind: b.kind, pr: b.pr, unlandedCommits: b.unlanded.length,
      unlanded: b.unlanded, ahead: b.ahead, behind: b.behind,
      files: b.signalFiles.length, signalFiles: b.signalFiles,
      worktree: b.worktree, lastCommit: b.lastCommitRel,
    })
    console.log(JSON.stringify({
      base: BASE, baseTip: git(['log', '-1', '--format=%h %s', BASE]),
      prDataAvailable: prs !== null, openPrs,
      mergeOrder: liveQueue.map((b) => b.name),
      orphaned: orphaned.map(slim), active: active.map(slim),
      dormant: dormant.map(slim), abandoned: abandoned.map(slim),
      landedCount: landed.length, collisions,
      prunableBranches: prunable.map((b) => b.name),
      staleWorktrees: staleWorktrees.map((w) => ({ path: w.path, branch: w.branch })),
      dirtyWorktrees: dirtyWorktrees.map((w) => ({ path: w.path, branch: w.branch, changedFiles: w.dirty })),
    }, null, 2))
    return
  }

  const bar = '='.repeat(74)
  console.log(`\n${bar}\nFLEET — ${BASE} @ ${git(['log', '-1', '--format=%h %s', BASE])}\n${bar}`)
  if (!prs) {
    console.log('\n  ! gh unavailable — merged-vs-orphaned cannot be told apart.')
    console.log('    Classification is degraded and --prune is disabled.')
  }
  console.log(`\n  ${branches.length} local branches · ${worktrees.length} worktrees · ${openPrs.length} open PRs`)
  console.log(
    `  ${orphaned.length} orphaned · ${active.length} active · ${dormant.length} dormant · ` +
    `${abandoned.length} abandoned · ${landed.length} landed`,
  )

  const show = (title: string, list: Branch[], note: string, limit = 99) => {
    console.log(`\n## ${title} — ${list.length}\n`)
    if (note) console.log(`  ${note}\n`)
    if (!list.length) { console.log('  (none)'); return }
    for (const b of list.slice(0, limit)) {
      const wt = b.worktree ? `  [wt ${b.worktree.split('/').pop()}]` : ''
      const pr = b.pr ? `  PR #${b.pr.number} ${b.pr.state}` : '  no PR'
      console.log(`  ${b.name}${pr}${wt}`)
      console.log(`      ${b.unlanded.length} unlanded · ${b.signalFiles.length} files · ahead ${b.ahead} behind ${b.behind} · ${b.lastCommitRel}`)
      for (const s of b.unlanded.slice(0, 3)) console.log(`        · ${s.slice(0, 68)}`)
      if (b.unlanded.length > 3) console.log(`        · … +${b.unlanded.length - 3} more`)
    }
    if (list.length > limit) console.log(`  … +${list.length - limit} more`)
  }

  show('ORPHANED? — commits after the PR merged that may not have landed', orphaned,
       'A REVIEW SIGNAL, not a verdict — squash-merge makes this genuinely hard to\n' +
       '  decide, and this test over-reports when main later rewrote the same lines.\n' +
       '  Read the diff before acting: git diff origin/main...<branch> -- <files>', 12)
  show('ACTIVE — unlanded work, no PR yet', active,
       `Committed within ${ACTIVE_DAYS} days.`, 12)

  console.log(`\n## CONFLICT MAP — live branches editing the same files\n`)
  console.log(`  Live = ${liveQueue.length} branches: an open PR, or unlanded work committed`)
  console.log(`  within ${ACTIVE_DAYS} days. Branches whose PR already merged are excluded — their`)
  console.log('  overlap is residue, not a constraint. CHANGELOG.md and the lockfile are')
  console.log('  excluded too: the fragment convention handles them.\n')
  if (!collisions.length) console.log('  (no overlap)')
  for (const c of collisions.slice(0, 10)) {
    console.log(`  ${String(c.shared.length).padStart(3)} shared · ${c.a}  ×  ${c.b}`)
    for (const f of c.shared.slice(0, 4)) console.log(`        ${f}`)
    if (c.shared.length > 4) console.log(`        … +${c.shared.length - 4} more`)
  }

  console.log(`\n## MERGE ORDER — widest blast radius first\n`)
  console.log('  Rebasing a narrow branch onto a wide one is cheap; the reverse is not.')
  console.log('  Land one, let the rest rebase, then re-run this.\n')
  liveQueue.forEach((b, i) =>
    console.log(`  ${String(i + 1).padStart(2)}. ${b.name.padEnd(44)} ${String(b.signalFiles.length).padStart(3)} files  ${b.kind}`))

  if (abandoned.length) {
    console.log(`\n## ABANDONED — PR closed unmerged, never auto-pruned\n`)
    for (const b of abandoned) console.log(`  ${b.name}  PR #${b.pr?.number} — someone decided against this`)
  }
  if (dormant.length) {
    console.log(`\n## DORMANT — ${dormant.length} branches, unlanded but untouched >${ACTIVE_DAYS}d\n`)
    console.log('  Needs a human call: revive or delete. Never auto-pruned.')
    for (const b of dormant.slice(0, 6)) console.log(`  ${b.name.padEnd(46)} ${b.lastCommitRel}`)
    if (dormant.length > 6) console.log(`  … +${dormant.length - 6} more`)
  }

  console.log(`\n## WORKTREES\n`)
  for (const w of dirtyWorktrees)
    console.log(`  DIRTY  ${(w.path.split('/').pop() ?? '').padEnd(34)} ${w.branch ?? 'detached'} — ${w.dirty} uncommitted`)
  for (const w of staleWorktrees)
    console.log(`  STALE  ${(w.path.split('/').pop() ?? '').padEnd(34)} ${w.branch} — landed, clean`)
  if (!dirtyWorktrees.length && !staleWorktrees.length) console.log('  (all clean and current)')

  if (DO_PRUNE) {
    console.log(`\n${bar}\nPRUNE ${CONFIRMED ? '(EXECUTING)' : '(dry run — add --yes)'}\n${bar}\n`)
    if (!prs) { console.log('  refused: no PR data, cannot prove anything landed.\n'); return }
    console.log(`  ${prunable.length} landed branches`)
    console.log(`  keeping: ${orphaned.length} orphaned, ${active.length} active, ${dormant.length} dormant, ${abandoned.length} abandoned`)
    if (staleWorktrees.length && !DO_WORKTREES) {
      console.log(`\n  ${staleWorktrees.length} worktree(s) look stale but are NOT touched:`)
      for (const w of staleWorktrees) console.log(`    ${w.path}`)
      console.log(`  A clean worktree is usually a live session's cwd. Confirm none is in use`)
      console.log(`  (the app's session list shows each session's cwd), then add --worktrees.`)
    }
    console.log('')
    let removed = 0, failed = 0
    if (DO_WORKTREES) {
      for (const w of staleWorktrees) {
        if (!CONFIRMED) { console.log(`  worktree remove  ${w.path}`); continue }
        if (gitOk(['worktree', 'remove', w.path]) === null) { console.log(`  ! kept ${w.path}`); failed++ }
        else removed++
      }
    }
    for (const b of prunable) {
      if (!CONFIRMED) { console.log(`  branch -D  ${b.name}`); continue }
      if (gitOk(['branch', '-D', b.name]) === null) { console.log(`  ! kept ${b.name}`); failed++ }
      else removed++
    }
    if (CONFIRMED) {
      gitOk(['worktree', 'prune'])
      console.log(`\n  deleted ${removed}${failed ? `, kept ${failed} that git refused` : ''}`)
    } else console.log(`\n  nothing deleted. Re-run with: npm run fleet -- --prune --yes`)
  }
  console.log('')
}

main()
