'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Radar } from 'lucide-react';
import { errText } from '@/lib/format-error';

interface Summary {
  gapsFound: number;
  probed: number;
  chUsable: number;
  chEmpty: number;
  chMissing: number;
  checklistFound: number;
  errors: number;
  durationMs: number;
}

type Status =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'done'; summary: Summary }
  | { kind: 'error'; msg: string };

/**
 * Re-run the CardHedger + checklist probe for every gap on the board.
 *
 * The nightly cron already fills this, so the button is for "I think CH added
 * the set since last night". It forces past the staleness window — see the
 * route.
 */
export default function ProbeGapsButton() {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const router = useRouter();

  async function run() {
    setStatus({ kind: 'running' });
    try {
      const res = await fetch('/api/admin/break-feed/probe', { method: 'POST' });
      // Gotcha #13 — a long route can time out at the platform and hand back
      // HTML, or an `error` that is an object. Never render it raw.
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setStatus({ kind: 'error', msg: errText(json?.error, `HTTP ${res.status}`) });
        return;
      }
      setStatus({ kind: 'done', summary: json as Summary });
      router.refresh();
    } catch (err) {
      setStatus({ kind: 'error', msg: errText(err, 'Probe failed') });
    }
  }

  const running = status.kind === 'running';

  return (
    <div className="flex items-center gap-3 flex-wrap">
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
        <Radar className={`w-4 h-4 ${running ? 'animate-pulse' : ''}`} />
        {running ? 'Checking CardHedger…' : 'Re-probe gaps'}
      </button>

      {status.kind === 'done' && (
        <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
          {status.summary.probed} probed · {status.summary.chUsable} onboardable ·{' '}
          {status.summary.chEmpty} CH set is empty · {status.summary.chMissing} not in CH ·{' '}
          {status.summary.checklistFound} with a checklist
          {status.summary.errors > 0 && (
            <span style={{ color: 'var(--danger, #b4433a)' }}>
              {' '}· {status.summary.errors} error(s)
            </span>
          )}
        </span>
      )}

      {status.kind === 'error' && (
        <span className="text-xs" style={{ color: 'var(--danger, #b4433a)' }}>
          {status.msg}
        </span>
      )}
    </div>
  );
}
