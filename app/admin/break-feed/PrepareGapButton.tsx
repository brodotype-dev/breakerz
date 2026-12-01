'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Wand2, Check, X, ExternalLink, AlertTriangle } from 'lucide-react';
import { errText } from '@/lib/format-error';
import { createProduct } from '@/app/admin/products/actions';

interface ProductDraft {
  name: string;
  year: string;
  sport_id: string | null;
  manufacturer: string;
  product_line: string | null;
  hobby_case_cost: number | null;
  bd_case_cost: number | null;
  jumbo_case_cost: number | null;
  hobby_autos_per_case: number | null;
  bd_autos_per_case: number | null;
  release_date: string | null;
  ch_set_name: string | null;
  lifecycle_status: 'pre_release' | 'live' | 'dormant';
  is_active: boolean;
}

interface PreparedGap {
  phrase: string;
  draft: ProductDraft;
  chCandidates: Array<{ set_name: string; year?: string; category?: string }>;
  checklist: { available: boolean; cards: number | null; checklistUrl: string; oddsUrl: string };
  missing: string[];
  actionable: boolean;
}

type Status =
  | { kind: 'idle' }
  | { kind: 'preparing' }
  | { kind: 'ready'; prepared: PreparedGap }
  | { kind: 'creating'; prepared: PreparedGap }
  | { kind: 'created'; id: string }
  | { kind: 'error'; msg: string };

export default function PrepareGapButton({
  phrase,
  sport,
}: {
  phrase: string;
  sport: string | null;
}) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  // Which CardHedger candidate to bind. prepareGap ranks them and pre-selects
  // the best, but the admin can override — CH's naming diverges from hobby
  // naming often enough that the top hit is a suggestion, not an answer.
  const [chChoice, setChChoice] = useState<string | null>(null);
  const router = useRouter();

  async function prepare() {
    setStatus({ kind: 'preparing' });
    try {
      const res = await fetch('/api/admin/break-feed/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phrase, sport }),
      });
      // Gotcha #13: a slow route can time out at the platform and return HTML,
      // and its `error` can be an object — never render it raw.
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setStatus({ kind: 'error', msg: errText(json?.error, `HTTP ${res.status}`) });
        return;
      }
      const prepared = json as PreparedGap;
      setChChoice(prepared.draft.ch_set_name);
      setStatus({ kind: 'ready', prepared });
    } catch (err) {
      setStatus({ kind: 'error', msg: errText(err, 'Prepare failed') });
    }
  }

  async function create(prepared: PreparedGap) {
    if (!prepared.draft.sport_id) return; // guarded by `actionable` in the UI too
    setStatus({ kind: 'creating', prepared });
    try {
      const res = await createProduct({
        name: prepared.draft.name,
        sport_id: prepared.draft.sport_id,
        manufacturer: prepared.draft.manufacturer,
        product_line: prepared.draft.product_line,
        year: prepared.draft.year,
        hobby_case_cost: null,
        bd_case_cost: null,
        jumbo_case_cost: null,
        hobby_autos_per_case: null,
        bd_autos_per_case: null,
        release_date: prepared.draft.release_date,
        ch_set_name: chChoice,
        lifecycle_status: prepared.draft.lifecycle_status,
        // INACTIVE on purpose. `is_active` publishes to the consumer Research
        // grid, where a product with no checklist, no CH match and no pricing
        // renders empty. The admin flips it on once it is actually priceable.
        is_active: false,
      });
      if (res.error || !res.id) {
        setStatus({ kind: 'error', msg: errText(res.error, 'Create failed') });
        return;
      }
      setStatus({ kind: 'created', id: res.id });
      router.refresh();
    } catch (err) {
      setStatus({ kind: 'error', msg: errText(err, 'Create failed') });
    }
  }

  if (status.kind === 'created') {
    return (
      <a
        href={`/admin/products/${status.id}`}
        className="inline-flex items-center gap-1 text-[11px] hover:underline"
        style={{ color: 'var(--positive, #2e7d4f)' }}
      >
        <Check className="w-3 h-3" />
        Created (inactive) — open
      </a>
    );
  }

  if (status.kind === 'idle' || status.kind === 'preparing' || status.kind === 'error') {
    return (
      <div className="space-y-1">
        <button
          onClick={prepare}
          disabled={status.kind === 'preparing'}
          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium transition-colors disabled:opacity-60"
          style={{
            border: '1px solid var(--terminal-border)',
            backgroundColor: 'var(--terminal-surface-hover)',
            color: 'var(--text-primary)',
          }}
        >
          <Wand2 className="w-3 h-3" />
          {status.kind === 'preparing' ? 'Checking CH + checklist…' : 'Prepare'}
        </button>
        {status.kind === 'error' && (
          <div className="text-[10px]" style={{ color: 'var(--danger, #b4433a)' }}>
            {status.msg}
          </div>
        )}
      </div>
    );
  }

  const { prepared } = status;
  const d = prepared.draft;
  const creating = status.kind === 'creating';

  return (
    <div
      className="rounded-lg p-2.5 space-y-2 text-[11px]"
      style={{
        border: '1px solid var(--terminal-border)',
        backgroundColor: 'var(--terminal-surface)',
        minWidth: '19rem',
      }}
    >
      {/* Derived, not guessed */}
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5" style={{ color: 'var(--text-tertiary)' }}>
        <span>Year</span>
        <span style={{ color: 'var(--text-primary)' }}>{d.year || '—'}</span>
        <span>Manufacturer</span>
        <span style={{ color: 'var(--text-primary)' }}>{d.manufacturer}</span>
        <span>Line</span>
        <span style={{ color: 'var(--text-primary)' }}>{d.product_line ?? '—'}</span>
        <span>Lifecycle</span>
        <span style={{ color: 'var(--text-primary)' }}>{d.lifecycle_status}</span>
      </div>

      {/* CardHedger — the field that decides whether matching finds anything */}
      <div className="space-y-1">
        <div style={{ color: 'var(--text-tertiary)' }}>CardHedger set</div>
        {prepared.chCandidates.length === 0 ? (
          <div className="flex items-start gap-1" style={{ color: 'var(--danger, #b4433a)' }}>
            <AlertTriangle className="w-3 h-3 shrink-0 mt-px" />
            <span>No matching set in CH — request it before onboarding.</span>
          </div>
        ) : (
          <select
            value={chChoice ?? ''}
            onChange={e => setChChoice(e.target.value || null)}
            className="w-full px-1.5 py-1 rounded text-[11px]"
            style={{
              border: '1px solid var(--terminal-border)',
              backgroundColor: 'var(--terminal-surface-hover)',
              color: 'var(--text-primary)',
            }}
          >
            {prepared.chCandidates.map(c => (
              <option key={c.set_name} value={c.set_name}>
                {c.set_name}
                {c.category ? ` · ${c.category}` : ''}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Checklist availability — a product with no checklist has no pool */}
      <div>
        <div style={{ color: 'var(--text-tertiary)' }}>Checklist</div>
        {prepared.checklist.available ? (
          <a
            href={prepared.checklist.checklistUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:underline"
            style={{ color: 'var(--text-primary)' }}
          >
            {prepared.checklist.cards ? `${prepared.checklist.cards} rows` : 'CSV found'}
            <ExternalLink className="w-3 h-3" />
          </a>
        ) : (
          <span style={{ color: 'var(--text-tertiary)' }}>No CSV found — source one manually</span>
        )}
      </div>

      {/* What a human must still supply. Never guessed — case costs in
          particular drive every slot price through breakCost. */}
      {prepared.missing.length > 0 && (
        <div style={{ color: 'var(--text-tertiary)' }}>
          Still needed: {prepared.missing.join(', ')}
        </div>
      )}

      <div className="flex items-center gap-2 pt-0.5">
        <button
          onClick={() => create(prepared)}
          disabled={creating || !d.sport_id}
          title={!d.sport_id ? 'No sport resolved — cannot file the product' : undefined}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors disabled:opacity-50"
          style={{
            border: '1px solid var(--terminal-border)',
            backgroundColor: 'var(--terminal-surface-hover)',
            color: 'var(--text-primary)',
          }}
        >
          <Check className="w-3 h-3" />
          {creating ? 'Creating…' : 'Create inactive'}
        </button>
        <button
          onClick={() => setStatus({ kind: 'idle' })}
          disabled={creating}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors disabled:opacity-50"
          style={{ color: 'var(--text-tertiary)' }}
        >
          <X className="w-3 h-3" />
          Cancel
        </button>
      </div>
    </div>
  );
}
