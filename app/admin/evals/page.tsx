import { FlaskConical, FileText, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { getEvalRuns, getEvalCases, getDatasetStats } from '@/lib/evals/read';
import { promptsWithConfig, promptCoverage } from '@/lib/evals/prompt-registry';
import ViewPromptButton from './ViewPromptButton';
import RunEvalButton from './RunEvalButton';

// Prompts & Evals.
//
// The page exists because the measurements had nowhere to live. `docs/prompts.md`
// ends with a "No evals" section and `lib/models.ts` says the model and effort
// choices are "judgement calls, not measurements" — this is where a judgement
// call becomes a number you can point at.
//
// Two panels, because there are two questions:
//   Prompts  what do we send, on which model, and is any of it measured
//   Evals    what happened when we last measured it
//
// Pure server read apart from the run button. Nothing here calls Claude on
// render — a page that spends money when you open it is a page you stop
// opening.

export const dynamic = 'force-dynamic';

const VERDICT_STYLE: Record<string, { label: string; color: string }> = {
  match: { label: 'match', color: '#22c55e' },
  drift: { label: 'drift', color: '#f97316' },
  mismatch: { label: 'MISMATCH', color: 'var(--danger, #b4433a)' },
  empty: { label: 'empty', color: 'var(--text-tertiary)' },
  error: { label: 'error', color: 'var(--danger, #b4433a)' },
};

export default async function EvalsPage({
  searchParams,
}: {
  searchParams: Promise<{ run?: string }>;
}) {
  const params = await searchParams;

  let runs: Awaited<ReturnType<typeof getEvalRuns>> = [];
  let dataset: Awaited<ReturnType<typeof getDatasetStats>> | null = null;
  let loadError: string | null = null;
  try {
    [runs, dataset] = await Promise.all([getEvalRuns(), getDatasetStats()]);
  } catch (err) {
    loadError = err instanceof Error ? err.message : 'failed to read eval tables';
  }

  const selectedRunId = params.run ?? runs[0]?.id ?? null;
  let cases: Awaited<ReturnType<typeof getEvalCases>> = [];
  if (selectedRunId) {
    try {
      cases = await getEvalCases(selectedRunId);
    } catch {
      cases = [];
    }
  }

  const prompts = promptsWithConfig();
  const coverage = promptCoverage();

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      {/* Hero */}
      <div
        className="relative overflow-hidden rounded-2xl p-8"
        style={{ background: 'var(--gradient-hero)', border: '1px solid var(--terminal-border)' }}
      >
        <div className="flex items-center gap-3 mb-4">
          <div
            className="w-12 h-12 rounded-xl flex items-center justify-center"
            style={{ background: 'var(--gradient-blue)', boxShadow: 'var(--glow-blue)' }}
          >
            <FlaskConical className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-3xl font-bold" style={{ color: 'var(--text-primary)' }}>
              Prompts &amp; Evals
            </h1>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              Every prompt we send Claude, and what happened the last time we measured one.{' '}
              <span style={{ color: 'var(--text-primary)' }}>
                {coverage.covered} of {coverage.total} prompts have an eval suite.
              </span>
            </p>
          </div>
        </div>

        {coverage.userFacingUncovered > 0 && (
          <div
            className="rounded-xl p-3 text-sm flex items-start gap-2"
            style={{ backgroundColor: 'rgba(249, 115, 22, 0.1)', color: 'var(--text-secondary)' }}
          >
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: '#f97316' }} />
            <span>
              {coverage.userFacingUncovered} user-facing prompt
              {coverage.userFacingUncovered === 1 ? '' : 's'} unmeasured — a regression there is
              visible to users before it is visible to us.
            </span>
          </div>
        )}
      </div>

      {loadError && (
        <div
          className="rounded-xl border p-4 text-sm"
          style={{ borderColor: 'var(--danger, #b4433a)', color: 'var(--danger, #b4433a)' }}
        >
          Could not read the eval tables: {loadError}
          <div className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>
            If this says the relation does not exist, the eval_runs migration has not been applied.
          </div>
        </div>
      )}

      {/* ─── Prompts ─── */}
      <section>
        <div className="mb-3 flex items-center gap-2">
          <FileText className="w-4 h-4" style={{ color: 'var(--text-tertiary)' }} />
          <h2 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
            Prompt registry
          </h2>
          <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
            mirrors docs/prompts.md · model + effort resolved live from lib/models.ts
          </span>
        </div>

        <div className="space-y-2">
          {prompts.map(p => (
            <div
              key={p.id}
              className="rounded-xl border p-4"
              style={{
                borderColor: 'var(--terminal-border)',
                backgroundColor: 'var(--terminal-surface)',
              }}
            >
              <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
                <div className="min-w-0">
                  <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {p.name}
                  </span>
                  {p.userFacing && (
                    <span
                      className="ml-2 text-[10px] px-2 py-0.5 rounded-full"
                      style={{ backgroundColor: 'rgba(59,130,246,0.12)', color: 'var(--accent-blue)' }}
                    >
                      user-facing
                    </span>
                  )}
                </div>
                {p.evalSuite ? (
                  <span
                    className="text-[10px] px-2 py-0.5 rounded-full flex items-center gap-1"
                    style={{ backgroundColor: 'rgba(74,222,128,0.12)', color: '#22c55e' }}
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    {p.evalSuite}
                  </span>
                ) : (
                  <span
                    className="text-[10px] px-2 py-0.5 rounded-full"
                    style={{ backgroundColor: 'rgba(148,163,184,0.12)', color: 'var(--text-tertiary)' }}
                    title="No eval suite — the model and effort choices here are judgement calls."
                  >
                    unmeasured
                  </span>
                )}
              </div>

              <p className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }}>
                {p.what}
              </p>
              {p.note && (
                <p className="text-xs mb-2" style={{ color: 'var(--text-tertiary)' }}>
                  {p.note}
                </p>
              )}

              <div
                className="text-[11px] font-mono flex gap-x-5 gap-y-1 flex-wrap"
                style={{ color: 'var(--text-tertiary)' }}
              >
                <span>{p.file}{p.line ? `:${p.line}` : ''}</span>
                <span>key {p.modelKey}</span>
                <span>{p.model}</span>
                <span>effort {p.effort}</span>
                <span>max_tokens {p.maxTokens}</span>
              </div>

              <ViewPromptButton id={p.id} renderable={!!p.renderable} />
            </div>
          ))}
        </div>
      </section>

      {/* ─── Dataset + run ─── */}
      {dataset && (
        <section>
          <div className="mb-3">
            <h2 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
              Insight replay
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
              Replays past <code>/insight</code> captures through the parser and compares entity
              resolution against the output a human approved or rejected.
            </p>
          </div>

          <div
            className="rounded-xl border p-4 mb-4"
            style={{
              borderColor: 'var(--terminal-border)',
              backgroundColor: 'var(--terminal-surface)',
            }}
          >
            <div className="flex gap-x-6 gap-y-1 flex-wrap text-xs font-mono mb-3">
              <span style={{ color: 'var(--text-primary)' }}>
                {dataset.replayable} replayable cases
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>
                {dataset.applied} approved (positive)
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>
                {dataset.discarded} rejected (negative)
              </span>
            </div>

            {dataset.excluded.length > 0 && (
              <div className="mb-3 text-xs" style={{ color: 'var(--text-tertiary)' }}>
                <div className="terminal-label-muted mb-1">Cannot be replayed</div>
                {dataset.excluded.map(e => (
                  <div key={e.reason}>
                    {e.rows} · {e.reason}
                  </div>
                ))}
              </div>
            )}

            <RunEvalButton replayable={dataset.replayable} />
          </div>

          <div className="mb-3 px-1 text-xs" style={{ color: 'var(--text-tertiary)' }}>
            A <strong>mismatch</strong> means the parser resolved a different entity than the human
            approved — the class every real incident belonged to (the roster cap that hid Wemby,
            Haiku substituting Sam Darnold for Russell Wilson). <strong>Drift</strong> means the
            same targets with different numbers. Note wording, confidence and update order are
            deliberately not compared; they move on every run and grading them would make the pass
            rate noise. On a <em>rejected</em> case the scoring inverts — reproducing output a human
            threw out is the bad outcome, so it reads as <strong>match</strong>, and no longer
            reproducing it reads as <strong>drift</strong>.
          </div>
        </section>
      )}

      {/* ─── Runs ─── */}
      {runs.length > 0 && (
        <section>
          <h2 className="text-lg font-bold mb-3" style={{ color: 'var(--text-primary)' }}>
            Run history
          </h2>
          <div className="space-y-2">
            {runs.map(r => {
              const isSelected = r.id === selectedRunId;
              const pct = r.total_cases > 0 ? (r.matched / r.total_cases) * 100 : 0;
              return (
                <a
                  key={r.id}
                  href={`/admin/evals?run=${r.id}`}
                  className="block rounded-xl border p-3 transition-colors"
                  style={{
                    borderColor: isSelected ? 'var(--accent-blue)' : 'var(--terminal-border)',
                    backgroundColor: 'var(--terminal-surface)',
                  }}
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="text-xs font-mono" style={{ color: 'var(--text-primary)' }}>
                      {new Date(r.started_at).toLocaleString()} · {r.model} · effort {r.effort}
                      {r.status !== 'complete' && (
                        <span style={{ color: '#f97316' }}> · {r.status}</span>
                      )}
                    </div>
                    <div className="text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>
                      <span style={{ color: '#22c55e' }}>{r.matched}</span>/
                      <span>{r.total_cases}</span> match ({pct.toFixed(0)}%)
                      {r.mismatched > 0 && (
                        <span style={{ color: 'var(--danger, #b4433a)' }}>
                          {' '}· {r.mismatched} mismatch
                        </span>
                      )}
                      {r.drift > 0 && <span style={{ color: '#f97316' }}> · {r.drift} drift</span>}
                      {r.est_cost_usd !== null && ` · $${Number(r.est_cost_usd).toFixed(4)}`}
                    </div>
                  </div>
                  {/* Attribution. Without it a run before a prompt edit and a
                      run after it differ only by timestamp, which makes a pass
                      rate unattributable. Pre-2026-12-03 runs have neither and
                      say so rather than showing a guessed value. */}
                  <div
                    className="text-[10.5px] font-mono mt-1 flex gap-x-4 gap-y-0.5 flex-wrap"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    <span title="Hash of the prompt wording. Moves when the template is edited; does not move as the roster grows.">
                      prompt{' '}
                      {r.prompt_fingerprint ?? <span style={{ opacity: 0.6 }}>not recorded</span>}
                    </span>
                    <span title="The deployment that ran the suite. Covers what the fingerprint cannot: max_tokens, streaming, the grader, the roster query.">
                      code{' '}
                      {r.git_sha ? (
                        r.git_sha.slice(0, 7)
                      ) : (
                        <span style={{ opacity: 0.6 }}>local / not recorded</span>
                      )}
                    </span>
                  </div>
                  {r.notes && (
                    <div className="text-[11px] mt-1" style={{ color: 'var(--text-tertiary)' }}>
                      {r.notes}
                    </div>
                  )}
                </a>
              );
            })}
          </div>
        </section>
      )}

      {/* ─── Cases for the selected run ─── */}
      {cases.length > 0 && (
        <section>
          <h2 className="text-lg font-bold mb-3" style={{ color: 'var(--text-primary)' }}>
            Cases — worst first
          </h2>
          <div className="space-y-2">
            {cases.map(c => {
              const style = VERDICT_STYLE[c.verdict] ?? VERDICT_STYLE.drift;
              return (
                <div
                  key={c.id}
                  className="rounded-xl border p-3"
                  style={{
                    borderColor:
                      c.verdict === 'mismatch' ? 'var(--danger, #b4433a)' : 'var(--terminal-border)',
                    backgroundColor: 'var(--terminal-surface)',
                  }}
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
                    <code className="text-xs" style={{ color: 'var(--text-primary)' }}>
                      {c.source_text ?? '—'}
                    </code>
                    <span
                      className="text-[10px] px-2 py-0.5 rounded-full shrink-0"
                      style={{ backgroundColor: 'rgba(148,163,184,0.1)', color: style.color }}
                    >
                      {style.label}
                    </span>
                  </div>
                  <div
                    className="text-[11px] font-mono mb-1"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    human {c.approved_status}
                    {c.duration_ms !== null && ` · ${(c.duration_ms / 1000).toFixed(1)}s`}
                    {c.input_tokens !== null && ` · ${c.input_tokens} in / ${c.output_tokens} out`}
                  </div>
                  {Array.isArray(c.diff) && c.diff.length > 0 && (
                    <ul className="text-xs space-y-0.5" style={{ color: style.color }}>
                      {c.diff.map((d, i) => (
                        <li key={i} className="font-mono">
                          {d}
                        </li>
                      ))}
                    </ul>
                  )}
                  {c.error && (
                    <div className="text-xs font-mono" style={{ color: 'var(--danger, #b4433a)' }}>
                      {c.error}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {runs.length === 0 && !loadError && (
        <div
          className="rounded-xl border p-8 text-center text-sm"
          style={{
            borderColor: 'var(--terminal-border)',
            backgroundColor: 'var(--terminal-surface)',
            color: 'var(--text-secondary)',
          }}
        >
          No runs yet. Start with 5 cases to see the shape before spending on the full set.
        </div>
      )}
    </div>
  );
}
