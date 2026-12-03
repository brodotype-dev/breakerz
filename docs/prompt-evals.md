# Prompt evals

`/admin/evals` — every prompt we send Claude, and what happened the last time we measured one.

Shipped 2026-12-02. Closes the `## No evals` section of [docs/prompts.md](prompts.md) and the
note in [lib/models.ts](../lib/models.ts) that the model and effort choices are
"judgement calls, not measurements".

---

## Why this is cheap to have

The dataset already existed. `pending_insights` has stored, on every Discord
`/insight` capture since 2026-04-30:

| column | what it is |
|---|---|
| `source_text` | the input |
| `parsed_updates` | the parser's output |
| `status` | the human's verdict — `applied` or `discarded` |

That is an input, an output and a **label** per row. It is the asset a hosted
prompt tool spends months helping you accumulate, and it was sitting unused.

This is also why Langfuse was not the answer: its headline feature is prompt
versioning, which git already does better here (prompts live in
`lib/insights-parser.ts`, reviewed in PRs, with `lib/models.ts` as one rollback
knob). What was actually missing was a place for measurements to live.

## The dataset, including what it cannot cover

42 rows are replayable — 25 `applied`, 17 `discarded`. The exclusions are not
arbitrary and the UI shows them, because a pass rate over 42 cases means
something different if you do not know what is missing:

| excluded | why |
|---|---|
| image-backed rows | `source_attachments` holds Discord CDN URLs that expire in ~24h. The input is gone. |
| `tracked_source_scrape` | `source_text` is a URL whose live content has changed. Re-scraping grades the parser against different input than the human saw. |
| `break_price` sheets | same — the screenshots are gone, and the text-only ones are price sheets, not narratives. |
| `pending` | no human label yet. |

A confident number computed from the wrong input is worse than no number, so
the loader drops these rather than scoring them.

## What is graded, and what is deliberately not

Grading an LLM output by equality is how evals become noise. Three things drift
legitimately on every run and are **not** compared:

- `note` / `source_note` wording
- `confidence`
- update order

What **is** compared is **entity resolution** — the set of `(kind, target id)`
pairs — because that is where every real incident lived:

| incident | shape |
|---|---|
| Wemby resolved to Cooper Flagg (#140) | roster query capped at 5,000 rows, so he was never a candidate |
| Russell Wilson resolved to Sam Darnold | Haiku associative substitution on a long roster |
| Dylan Harper resolved to `3D-37` (#113) | a card code sitting in the players table |

None would be caught by a pass rate over prose. All three are a **changed
target**, which is why `mismatch` is its own verdict and sorts first.

### Verdicts

| verdict | meaning |
|---|---|
| `match` | same targets, same kinds, numbers within 1% |
| `drift` | same targets, but a number or kind moved |
| `mismatch` | **different targets** — read these first |
| `empty` | parser returned nothing |
| `error` | the call failed |

### Rejected cases invert

A `discarded` row is a **negative** label: the human threw that output away.
So reproducing it is the bad outcome. On those rows `match` means *still
broken* and `drift` means *fixed*. Without that inversion a 17-row negative
set would silently inflate the pass rate.

## Running one

`/admin/evals` → Insight replay → pick a case count, a model, and a reason.

Start at **5 cases**. Every case is a real API call against the ~2,900-player
roster prompt, they run serially, and the route has the usual 300s cap — the
full 42 will not finish in one invocation. `limit` exists for that as much as
for cost.

Also drivable with `Authorization: Bearer ${CRON_SECRET}`:

```bash
curl -X POST https://www.getbreakiq.com/api/admin/evals/run \
  -H "Authorization: Bearer $CRON_SECRET" \
  -H 'Content-Type: application/json' \
  -d '{"limit": 5, "notes": "baseline"}'
```

## The question this was really built for

`lib/models.ts` says, of Haiku 5.5:

> we have never tested Haiku under correct conditions. Worth a side-by-side
> before switching; don't flip it blind.

Haiku 5.5 is **20× cheaper** than Sonnet 5.5 on input ($0.10 vs $2.00/MTok) and
is aimed squarely at extraction work. The structural fix for the original Haiku
incident (scoping the roster to active-product players, PR #140) landed *after*
Haiku was abandoned, so the old evidence no longer applies.

A run is tagged with the model and effort actually used, so this is now one
button twice:

1. run the set on `claude-sonnet-5-5` — baseline
2. run the same set on `claude-haiku-5-5`
3. compare `mismatch` counts, not pass rates

Same reasoning for `EFFORT`, which is pinned at `low` everywhere on judgement
rather than measurement.

## Files

| file | what |
|---|---|
| [lib/evals/grading.ts](../lib/evals/grading.ts) | pure grading — no Supabase import, so it is testable |
| [lib/evals/insight-replay.ts](../lib/evals/insight-replay.ts) | dataset loader + runner + persistence |
| [lib/evals/prompt-registry.ts](../lib/evals/prompt-registry.ts) | the 9 prompts as data; mirrors docs/prompts.md |
| [lib/evals/read.ts](../lib/evals/read.ts) | read side for the admin page |
| [app/admin/evals/page.tsx](../app/admin/evals/page.tsx) | the surface |
| [scripts/verify-eval-grading.ts](../scripts/verify-eval-grading.ts) | 18 grading cases, `npm run verify:evals` |

`grading.ts` is split out for the same reason `lib/observation-ranking.ts` was:
`insight-replay.ts` builds a Supabase client at module scope, which made the
grader unimportable from a test. The "pure functions" claim was false until it
was its own file.

## Open

- **Only one suite.** 1 of 9 prompts is covered. The verdict prompt is the next most valuable — it is the only user-facing prose we generate — but it has no labelled dataset, so it needs graded human judgement rather than a replay.
- **`break_price` has no suite** and is the second-biggest prompt. Its captures are image-backed, so a replay suite would need screenshots stored somewhere that does not expire.
- **No call logging.** This measures prompts on demand; it does not record what production actually did. That remains the other half of the original gap — a table of model, tokens, latency and outcome per live call, wrapped in `lib/models.ts`.
