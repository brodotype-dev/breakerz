'use client';

import { useState } from 'react';
import { Eye, Copy, X } from 'lucide-react';
import { errText } from '@/lib/format-error';

// "Show me the prompt."
//
// The registry stores pointers, not text, and that is the right call for
// storage — docs/prompts.md: "This is an index, not a copy… a pasted copy here
// would be wrong within a week." But the thing you actually want to read is
// the prompt as SENT, which no file contains: it interpolates a ~2,900-player
// roster fetched at request time, and the roster is where the Wemby
// misattribution lived. So this asks the server to render it through the same
// builder production calls. One roster query, no tokens.

interface Rendered {
  name: string;
  text: string;
  chars: number;
  approxTokens: number;
  rosterSize: number;
  productsCount: number;
  fingerprint: string;
}

type Status =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'done'; prompt: Rendered }
  | { kind: 'error'; msg: string };

export default function ViewPromptButton({ id, renderable }: { id: string; renderable: boolean }) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [copied, setCopied] = useState(false);

  if (!renderable) {
    return (
      <span
        className="text-[11px]"
        style={{ color: 'var(--text-tertiary)' }}
        title="This prompt is still an inline template literal. Rendering it means extracting a builder the way lib/prompts/insight-prompt.ts was extracted — a second rendering path would drift from the one production uses."
      >
        no builder yet — read it in the file
      </span>
    );
  }

  async function load() {
    setStatus({ kind: 'loading' });
    try {
      const res = await fetch('/api/admin/evals/prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      // Gotcha #13: a platform error (timeout / 500) shapes `error` as an
      // OBJECT, and rendering that as a React child throws error #31 and
      // replaces the whole admin page with the Next error overlay. errText
      // flattens it; the .catch covers a non-JSON body.
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setStatus({ kind: 'error', msg: errText(json?.error, `HTTP ${res.status}`) });
        return;
      }
      setStatus({ kind: 'done', prompt: json as Rendered });
    } catch (err) {
      setStatus({ kind: 'error', msg: errText(err, 'Request failed') });
    }
  }

  if (status.kind === 'done') {
    const p = status.prompt;
    return (
      <div className="mt-2 w-full">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-1">
          <span className="text-[11px] font-mono" style={{ color: 'var(--text-tertiary)' }}>
            {p.chars.toLocaleString()} chars · ~{p.approxTokens.toLocaleString()} tokens (rough) ·
            roster {p.rosterSize.toLocaleString()} · products {p.productsCount} · fingerprint{' '}
            <span style={{ color: 'var(--text-secondary)' }}>{p.fingerprint}</span>
          </span>
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                navigator.clipboard?.writeText(p.text).then(
                  () => { setCopied(true); setTimeout(() => setCopied(false), 1500); },
                  () => {},
                );
              }}
              className="text-[11px] inline-flex items-center gap-1 hover:underline"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Copy className="w-3 h-3" />
              {copied ? 'copied' : 'copy'}
            </button>
            <button
              onClick={() => setStatus({ kind: 'idle' })}
              className="text-[11px] inline-flex items-center gap-1 hover:underline"
              style={{ color: 'var(--text-tertiary)' }}
            >
              <X className="w-3 h-3" />
              hide
            </button>
          </div>
        </div>
        <pre
          className="text-[10.5px] leading-relaxed font-mono overflow-auto rounded-lg p-3 whitespace-pre-wrap"
          style={{
            maxHeight: '28rem',
            border: '1px solid var(--terminal-border)',
            backgroundColor: 'var(--terminal-bg)',
            color: 'var(--text-secondary)',
          }}
        >
          {p.text}
        </pre>
        <p className="text-[10.5px] mt-1" style={{ color: 'var(--text-tertiary)' }}>
          Rendered through the builder production calls, so it cannot drift from what we send. The
          narrative is a placeholder; the roster and product blocks are live. Editing it is a code
          change — git is the version history, which is why there is no edit box here.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-1">
      <button
        onClick={load}
        disabled={status.kind === 'loading'}
        className="text-[11px] inline-flex items-center gap-1 hover:underline disabled:opacity-50"
        style={{ color: 'var(--accent-blue)' }}
      >
        <Eye className="w-3 h-3" />
        {status.kind === 'loading' ? 'rendering…' : 'View the prompt as sent'}
      </button>
      {status.kind === 'error' && (
        <p className="text-[11px] mt-1" style={{ color: '#fca5a5' }}>
          {status.msg}
        </p>
      )}
    </div>
  );
}
