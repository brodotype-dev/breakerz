'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import { errText } from '@/lib/format-error';

interface Summary {
  shopsProcessed: number;
  breaksSeen: number;
  breaksSkippedArchived: number;
  slotsSeen: number;
  slotAskRowsWritten: number;
  matchedBreaks: number;
  unmatchedBreaks: number;
  teamsResolved: number;
  playersResolved: number;
  slotsUnresolved: number;
  observationsWritten: number;
  observationsSkippedUnchanged: number;
  errors?: Array<{ shop: string; message: string }>;
}

type Status =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'done'; summary: Summary }
  | { kind: 'error'; msg: string };

export default function RefreshBreakerAsksButton() {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const router = useRouter();

  async function run() {
    setStatus({ kind: 'running' });
    try {
      const res = await fetch('/api/admin/refresh-breaker-asks', { method: 'POST' });
      // A long route can time out at the platform and return HTML or an
      // error OBJECT, so never assume the body parses and always run it
      // through errText (CLAUDE.md gotcha #13).
      const json = await res.json().catch(() => null);

      if (!res.ok) {
        setStatus({ kind: 'error', msg: errText(json?.error, `HTTP ${res.status}`) });
        return;
      }

      setStatus({ kind: 'done', summary: json as Summary });
      router.refresh();
    } catch (err) {
      setStatus({ kind: 'error', msg: errText(err, 'Refresh failed') });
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
        <RefreshCw className={`w-4 h-4 ${running ? 'animate-spin' : ''}`} />
        {running ? 'Pulling storefronts…' : 'Pull breaker asks'}
      </button>

      {status.kind === 'done' && (
        <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
          {status.summary.shopsProcessed} shop
          {status.summary.shopsProcessed === 1 ? '' : 's'} · {status.summary.breaksSeen} breaks ·{' '}
          {status.summary.slotAskRowsWritten} slot asks ·{' '}
          {status.summary.matchedBreaks} matched to a product ·{' '}
          {status.summary.observationsWritten} observations written
          {status.summary.observationsSkippedUnchanged > 0 &&
            ` · ${status.summary.observationsSkippedUnchanged} unchanged`}
          {status.summary.breaksSkippedArchived > 0 &&
            ` · ${status.summary.breaksSkippedArchived} archived skipped`}
          {status.summary.errors && status.summary.errors.length > 0 && (
            <span style={{ color: 'var(--danger, #b4433a)' }}>
              {' '}
              · {status.summary.errors.length} error(s):{' '}
              {/* errors are objects now — render the message, never the object,
                  or React throws error #31 (CLAUDE.md gotcha #13). */}
              {status.summary.errors[0].shop}: {status.summary.errors[0].message}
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
