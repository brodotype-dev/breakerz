'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Play } from 'lucide-react';
import { errText } from '@/lib/format-error';

interface Summary {
  runId: string;
  model: string;
  effort: string;
  totalCases: number;
  matched: number;
  drift: number;
  mismatched: number;
  emptyCases: number;
  errored: number;
  estCostUsd: number | null;
  durationMs: number;
}

type Status =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'done'; summary: Summary }
  | { kind: 'error'; msg: string };

const MODELS = [
  { value: '', label: 'Current (MODELS.matcher)' },
  { value: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
  { value: 'claude-haiku-5-5', label: 'Haiku 5.5 — 20× cheaper, untested' },
];

export default function RunEvalButton({ replayable }: { replayable: number }) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [limit, setLimit] = useState('5');
  const [model, setModel] = useState('');
  const [notes, setNotes] = useState('');
  const router = useRouter();

  async function run() {
    setStatus({ kind: 'running' });
    try {
      const res = await fetch('/api/admin/evals/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          limit: limit ? Number(limit) : undefined,
          model: model || undefined,
          notes: notes || undefined,
        }),
      });
      // A long route can time out at the platform and return HTML or an error
      // OBJECT, so never assume the body parses and always run it through
      // errText (CLAUDE.md gotcha #13).
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setStatus({ kind: 'error', msg: errText(json?.error, `HTTP ${res.status}`) });
        return;
      }
      setStatus({ kind: 'done', summary: json as Summary });
      router.refresh();
    } catch (err) {
      setStatus({ kind: 'error', msg: errText(err, 'Eval run failed') });
    }
  }

  const running = status.kind === 'running';

  return (
    <div className="space-y-3">
      <div className="flex items-end gap-3 flex-wrap">
        <label className="flex flex-col gap-1">
          <span className="terminal-label-muted">Cases</span>
          <input
            value={limit}
            onChange={e => setLimit(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder={String(replayable)}
            className="w-20 px-2 py-1.5 rounded-lg text-sm font-mono"
            style={{
              border: '1px solid var(--terminal-border)',
              backgroundColor: 'var(--terminal-surface)',
              color: 'var(--text-primary)',
            }}
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="terminal-label-muted">Model under test</span>
          <select
            value={model}
            onChange={e => setModel(e.target.value)}
            className="px-2 py-1.5 rounded-lg text-sm"
            style={{
              border: '1px solid var(--terminal-border)',
              backgroundColor: 'var(--terminal-surface)',
              color: 'var(--text-primary)',
            }}
          >
            {MODELS.map(m => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 flex-1 min-w-[200px]">
          <span className="terminal-label-muted">Why this run</span>
          <input
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="baseline before prompt edit"
            className="w-full px-2 py-1.5 rounded-lg text-sm"
            style={{
              border: '1px solid var(--terminal-border)',
              backgroundColor: 'var(--terminal-surface)',
              color: 'var(--text-primary)',
            }}
          />
        </label>

        <button
          onClick={run}
          disabled={running}
          className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-60"
          style={{
            border: '1px solid var(--terminal-border)',
            backgroundColor: 'var(--terminal-surface-hover)',
            color: 'var(--text-primary)',
          }}
        >
          <Play className={`w-4 h-4 ${running ? 'animate-pulse' : ''}`} />
          {running ? 'Running…' : 'Run eval'}
        </button>
      </div>

      <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
        Every case is a real API call against the full roster prompt, and they run
        serially inside a 300s cap — so start small. Leave Cases blank to attempt all{' '}
        {replayable}, but expect a timeout before it finishes.
      </p>

      {status.kind === 'done' && (
        <div className="text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>
          {status.summary.model} · {status.summary.totalCases} cases ·{' '}
          <span style={{ color: '#22c55e' }}>{status.summary.matched} match</span> ·{' '}
          <span style={{ color: '#f97316' }}>{status.summary.drift} drift</span> ·{' '}
          <span style={{ color: 'var(--danger, #b4433a)' }}>
            {status.summary.mismatched} mismatch
          </span>
          {status.summary.emptyCases > 0 && ` · ${status.summary.emptyCases} empty`}
          {status.summary.errored > 0 && ` · ${status.summary.errored} error`}
          {status.summary.estCostUsd !== null &&
            ` · $${status.summary.estCostUsd.toFixed(4)}`}
          {` · ${(status.summary.durationMs / 1000).toFixed(0)}s`}
        </div>
      )}

      {status.kind === 'error' && (
        <div className="text-xs" style={{ color: 'var(--danger, #b4433a)' }}>
          {status.msg}
        </div>
      )}
    </div>
  );
}
