'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import { ClipboardList, Plus, Clock, ArrowLeft, Sparkles, Trophy, Meh, ThumbsDown, ChevronDown, Download, Upload, X, Search, Check, Pencil, Trash2 } from 'lucide-react';
import { formatCurrency, signalLabel } from '@/lib/engine';
import type { Signal, Platform, BreakOutcome, BreakStatus, BreakFormat } from '@/lib/types';
import type { AnalysisResult } from '@/lib/analysis';
import TeamChip from '@/components/breakiq/TeamChip';
import AnalysisResultPanel from '@/components/breakiq/AnalysisResultPanel';
import { InfoTip } from '@/components/breakiq/ds';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

interface Product {
  id: string;
  name: string;
  year: string;
  sport: { name: string };
  hobby_case_cost: number | null;
  bd_case_cost: number | null;
  jumbo_case_cost: number | null;
  hobby_am_case_cost: number | null;
  bd_am_case_cost: number | null;
  jumbo_am_case_cost: number | null;
}

interface PlayerOption {
  id: string;
  name: string;
  team: string;
  is_rookie: boolean;
}

/**
 * Raw row of the `player_products` select further down. supabase-js infers an
 * embedded relation as an array from the select string (which carries no
 * cardinality), but PostgREST returns a single object for a many-to-one
 * embed — hence `r.player.name` in the mapper and the `unknown` launder on
 * the cast. `team` is nullable, which is what the mapper's `!!r.team` filter
 * is screening for.
 */
type PlayerProductQueryRow = {
  id: string;
  player: { name: string; team: string | null; is_rookie: boolean } | null;
};

interface BreakRecord {
  id: string;
  product_id: string;
  // v2 multi-* shape — these are the fields the page reads. Old single-team
  // columns still exist on the DB row but are nullable; legacy rows have
  // been backfilled to single-element teams arrays.
  teams: string[];
  extra_player_product_ids: string[];
  formats: { hobby: number; bd: number; jumbo: number };
  ask_price: number;
  platform: Platform;
  platform_other: string | null;
  snapshot_signal: Signal | null;
  snapshot_value_pct: number | null;
  snapshot_fair_value: number | null;
  snapshot_analysis: string | null;
  snapshot_top_players: Array<{ name: string; team?: string; isRookie: boolean; isIcon: boolean; evMid: number; evHigh: number }> | null;
  outcome: BreakOutcome | null;
  outcome_notes: string | null;
  status: BreakStatus;
  is_test?: boolean;
  created_at: string;
  completed_at: string | null;
  product?: { id: string; name: string; year: string; slug: string; sport: { name: string } };
}

const FORMAT_DEFS: Array<{ key: BreakFormat; label: string }> = [
  { key: 'hobby', label: 'Hobby' },
  { key: 'jumbo', label: 'Jumbo' },
  { key: 'bd',    label: 'BD' },
];

function effectiveCaseCost(p: Product, fmt: BreakFormat): number | null {
  if (fmt === 'hobby') return p.hobby_am_case_cost ?? p.hobby_case_cost ?? null;
  if (fmt === 'bd')    return p.bd_am_case_cost ?? p.bd_case_cost ?? null;
  return p.jumbo_am_case_cost ?? p.jumbo_case_cost ?? null;
}

function summarizeFormatMix(formats: { hobby: number; bd: number; jumbo: number }): string {
  const parts: string[] = [];
  if (formats.hobby > 0) parts.push(`${formats.hobby} Hobby`);
  if (formats.jumbo > 0) parts.push(`${formats.jumbo} Jumbo`);
  if (formats.bd    > 0) parts.push(`${formats.bd} BD`);
  return parts.join(' + ') || '0 cases';
}

type View = 'list' | 'new' | 'log';

// Carried from the analyzer's "Log this break" CTA via query params → BreakForm.
type BreakFormPrefill = {
  productId: string;
  teams: string[];
  formats: { hobby: number; bd: number; jumbo: number };
  askPrice: string;
};

const PLATFORMS: { value: Platform; label: string }[] = [
  { value: 'fanatics_live', label: 'Fanatics Live' },
  { value: 'whatnot', label: 'Whatnot' },
  { value: 'ebay', label: 'eBay' },
  { value: 'dave_adams', label: "Dave & Adam's" },
  { value: 'layton_sports', label: 'Layton Sports Cards' },
  { value: 'local_card_shop', label: 'Local Card Shop' },
  { value: 'other', label: 'Other / Private' },
];

const OUTCOME_OPTIONS: { value: BreakOutcome; label: string; icon: typeof Trophy; color: string }[] = [
  { value: 'win', label: 'Win', icon: Trophy, color: 'var(--signal-buy)' },
  { value: 'mediocre', label: 'Mediocre', icon: Meh, color: 'var(--signal-watch)' },
  { value: 'bust', label: 'Bust', icon: ThumbsDown, color: 'var(--signal-pass)' },
];

const signalColors: Record<Signal, string> = {
  BUY: 'var(--signal-buy)',
  WATCH: 'var(--signal-watch)',
  PASS: 'var(--signal-pass)',
};

const PLATFORM_LABELS: Record<Platform, string> = {
  fanatics_live: 'Fanatics Live',
  whatnot: 'Whatnot',
  ebay: 'eBay',
  dave_adams: "Dave & Adam's",
  layton_sports: 'Layton Sports Cards',
  local_card_shop: 'Local Card Shop',
  other: 'Other / Private',
};

function computeStats(breaks: BreakRecord[]) {
  const active = breaks.filter(b => b.status !== 'abandoned');
  const completed = breaks.filter(b => b.status === 'completed' && b.outcome);
  const totalSpent = active.reduce((sum, b) => sum + Number(b.ask_price), 0);

  const wins = completed.filter(b => b.outcome === 'win').length;
  const mediocres = completed.filter(b => b.outcome === 'mediocre').length;
  const busts = completed.filter(b => b.outcome === 'bust').length;

  // Avg vs Fair: mean of (ask − fair) / fair across active breaks that carry a
  // usable fair-value snapshot. Descriptive only — positive means the user has
  // paid over our number on average, negative means under. Sample size is
  // surfaced alongside so a single break can't masquerade as a trend.
  const withFair = active.filter(
    b => b.snapshot_fair_value != null && Number(b.snapshot_fair_value) > 0
  );
  const avgVsFair = withFair.length
    ? withFair.reduce(
        (sum, b) => sum + (Number(b.ask_price) - Number(b.snapshot_fair_value)) / Number(b.snapshot_fair_value),
        0
      ) / withFair.length
    : null;

  // Signal mix: how many of the user's breaks our model flagged BUY / WATCH /
  // PASS at the moment they logged them.
  const withSignal = active.filter(b => b.snapshot_signal);
  const signalMix = {
    BUY: withSignal.filter(b => b.snapshot_signal === 'BUY').length,
    WATCH: withSignal.filter(b => b.snapshot_signal === 'WATCH').length,
    PASS: withSignal.filter(b => b.snapshot_signal === 'PASS').length,
  };

  return {
    totalBreaks: active.length,
    totalSpent,
    wins,
    mediocres,
    busts,
    avgVsFair,
    avgVsFairSample: withFair.length,
    signalMix,
    signalSample: withSignal.length,
  };
}

function exportBreaksCSV(breaks: BreakRecord[]) {
  // CSV columns mirror what My Breaks v2 supports. Teams join with `;` so
  // commas inside team names don't collide with the field separator. Format
  // counts are split across three columns rather than a single string for
  // easier spreadsheet usage.
  const headers = ['Date', 'Product', 'Teams', 'Hobby Cases', 'BD Cases', 'Jumbo Cases', 'Ask Price', 'Platform', 'Signal', 'Fair Value', 'Value %', 'Outcome', 'Notes', 'Status'];
  const rows = breaks.filter(b => b.status !== 'abandoned').map(b => [
    new Date(b.created_at).toLocaleDateString(),
    b.product?.name ?? '',
    (b.teams ?? []).join(';'),
    b.formats?.hobby ?? 0,
    b.formats?.bd ?? 0,
    b.formats?.jumbo ?? 0,
    b.ask_price,
    PLATFORM_LABELS[b.platform] ?? b.platform,
    b.snapshot_signal ?? '',
    b.snapshot_fair_value ?? '',
    b.snapshot_value_pct ? `${Number(b.snapshot_value_pct).toFixed(1)}%` : '',
    b.outcome ?? '',
    (b.outcome_notes ?? '').replace(/"/g, '""'),
    b.status,
  ]);

  const csv = [headers, ...rows].map(r => r.map(c => `"${c}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `my-breaks-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadImportTemplate() {
  const headers = ['Product Name', 'Year', 'Teams (semicolon-separated)', 'Hobby Cases', 'BD Cases', 'Jumbo Cases', 'Ask Price', 'Platform (fanatics_live/whatnot/ebay/dave_adams/layton_sports/local_card_shop/other)', 'Outcome (win/mediocre/bust)', 'Notes'];
  const example = ['2025 Bowman Chrome', '2025', 'New York Yankees;Boston Red Sox', '1', '0', '0', '125', 'whatnot', 'win', 'Pulled a nice auto'];
  const csv = [headers, example].map(r => r.map(c => `"${c}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'breakiq-import-template.csv';
  a.click();
  URL.revokeObjectURL(url);
}

export default function MyBreaksPage() {
  // Deep-link support: `?view=new` (primary "Log a Break" nav action) or
  // `?view=log` lands the user directly on the corresponding form instead
  // of the list. Falls back to 'list' if the param is absent or unknown.
  const searchParams = useSearchParams();
  const initialView = ((): View => {
    const v = searchParams.get('view');
    return v === 'new' || v === 'log' ? v : 'list';
  })();
  const [view, setView] = useState<View>(initialView);

  // Prefill from the analyzer's "Log this break" CTA — carries the config the
  // user just analyzed (product / teams / format mix / ask) so they don't
  // re-enter it. Only meaningful on the `new` form; absent params → empty form.
  const prefill = ((): BreakFormPrefill | undefined => {
    const productId = searchParams.get('productId');
    if (!productId) return undefined;
    const num = (k: string) => { const n = Number(searchParams.get(k)); return Number.isFinite(n) && n > 0 ? n : 0; };
    return {
      productId,
      teams: (searchParams.get('teams') ?? '').split(',').map(t => t.trim()).filter(Boolean),
      formats: { hobby: num('hobby'), bd: num('bd'), jumbo: num('jumbo') },
      askPrice: searchParams.get('ask') ?? '',
    };
  })();

  const [breaks, setBreaks] = useState<BreakRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);

  useEffect(() => {
    Promise.all([
      fetch('/api/my-breaks').then(r => r.json()),
      fetch('/api/analysis').then(r => r.json()),
    ]).then(([breaksData, productsData]) => {
      setBreaks(breaksData.breaks ?? []);
      setProducts(productsData.products ?? []);
      setLoading(false);
    });
  }, []);

  function refreshBreaks() {
    fetch('/api/my-breaks').then(r => r.json()).then(d => setBreaks(d.breaks ?? []));
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: 'var(--terminal-bg)' }}>
        <div className="w-8 h-8 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: 'var(--accent-blue)', borderTopColor: 'transparent' }} />
      </div>
    );
  }

  return (
    <div className="min-h-screen" style={{ backgroundColor: 'var(--terminal-bg)' }}>
      {/* Hero header */}
      <div
        className="relative overflow-hidden border-b"
        style={{ background: 'var(--gradient-hero)', borderColor: 'var(--terminal-border)' }}
      >
        <div className="absolute inset-0 opacity-5" style={{ backgroundImage: 'radial-gradient(circle at 2px 2px, var(--accent-blue) 1px, transparent 0)', backgroundSize: '40px 40px' }} />
        <div className="relative px-4 sm:px-6 py-4 sm:py-6 max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0" style={{ background: 'var(--gradient-blue)', boxShadow: 'var(--glow-blue)' }}>
              <ClipboardList className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold" style={{ color: 'var(--text-primary)' }}>My Breaks</h1>
              <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>Track your breaks, see how you did</p>
            </div>
          </div>
          {view === 'list' && (
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setView('new')}
                className="flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg text-sm font-bold text-white transition-all hover:opacity-90"
                style={{ background: 'var(--gradient-blue)' }}
              >
                <Plus className="w-4 h-4" /> New Break
              </button>
              <button
                onClick={() => setView('log')}
                className="flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg text-sm font-semibold transition-all hover:opacity-80"
                style={{ backgroundColor: 'var(--terminal-surface)', color: 'var(--text-secondary)', border: '1px solid var(--terminal-border)' }}
              >
                <Clock className="w-4 h-4" /> Log Previous
              </button>
              {breaks.length > 0 && (
                <button
                  onClick={() => exportBreaksCSV(breaks)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-all hover:opacity-80"
                  style={{ backgroundColor: 'var(--terminal-surface)', color: 'var(--text-tertiary)', border: '1px solid var(--terminal-border)' }}
                  title="Export CSV"
                >
                  <Download className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
          {view !== 'list' && (
            <button
              onClick={() => setView('list')}
              className="flex items-center gap-1.5 text-sm font-medium self-start"
              style={{ color: 'var(--text-secondary)' }}
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
          )}
        </div>
      </div>

      <div className="px-4 sm:px-6 py-4 sm:py-6 max-w-5xl mx-auto">
        {view === 'list' && (
          <BreakList
            breaks={breaks}
            products={products}
            onRefresh={refreshBreaks}
            onStartLog={() => setView('log')}
          />
        )}
        {(view === 'new' || view === 'log') && (
          <BreakForm
            mode={view === 'new' ? 'new' : 'log'}
            products={products}
            prefill={view === 'new' ? prefill : undefined}
            onSaved={() => { refreshBreaks(); setView('list'); }}
            onCancel={() => setView('list')}
          />
        )}
      </div>
    </div>
  );
}

// ── Break List ────────────────────────────────────────────────────────────────

type TimeFilter = 'all' | '1w' | '1m' | '3m' | '6m' | '1y';

const TIME_OPTIONS: { value: TimeFilter; label: string }[] = [
  { value: 'all', label: 'All Time' },
  { value: '1w', label: 'Week' },
  { value: '1m', label: 'Month' },
  { value: '3m', label: 'Quarter' },
  { value: '6m', label: '6 Months' },
  { value: '1y', label: 'Year' },
];

function getTimeFilterDate(filter: TimeFilter): Date | null {
  if (filter === 'all') return null;
  const now = new Date();
  const ms: Record<string, number> = {
    '1w': 7 * 86400000,
    '1m': 30 * 86400000,
    '3m': 90 * 86400000,
    '6m': 180 * 86400000,
    '1y': 365 * 86400000,
  };
  return new Date(now.getTime() - ms[filter]);
}

function BreakList({
  breaks,
  products,
  onRefresh,
  onStartLog,
}: {
  breaks: BreakRecord[];
  products: Product[];
  onRefresh: () => void;
  onStartLog: () => void;
}) {
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('all');
  const [platformFilter, setPlatformFilter] = useState<Platform | ''>('');
  const [outcomeFilter, setOutcomeFilter] = useState<BreakOutcome | ''>('');

  // Apply filters
  const cutoff = getTimeFilterDate(timeFilter);
  const filtered = breaks.filter(b => {
    if (cutoff && new Date(b.created_at) < cutoff) return false;
    if (platformFilter && b.platform !== platformFilter) return false;
    if (outcomeFilter && b.outcome !== outcomeFilter) return false;
    return true;
  });

  const pending = filtered.filter(b => b.status === 'pending');
  const completed = filtered.filter(b => b.status === 'completed');
  const abandoned = filtered.filter(b => b.status === 'abandoned');

  const stats = computeStats(filtered);
  const hasFilters = timeFilter !== 'all' || platformFilter !== '' || outcomeFilter !== '';

  if (breaks.length === 0) {
    return (
      <div className="rounded-xl border-2 border-dashed p-10 sm:p-12 text-center" style={{ borderColor: 'var(--terminal-border)' }}>
        <ClipboardList className="w-12 h-12 mx-auto mb-4 opacity-20" style={{ color: 'var(--text-secondary)' }} />
        <p className="text-lg font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>No breaks logged yet</p>
        <p className="text-sm mb-6 max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
          Track your breaks to see how your spending compares to actual results over time.
        </p>
        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          <Link
            href="/analysis"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all hover:opacity-90"
            style={{ background: 'var(--accent-blue)', color: 'white', boxShadow: '0 2px 8px rgba(127,168,201,0.25)' }}
          >
            <Sparkles className="w-4 h-4" />
            Research a break
          </Link>
          <button
            onClick={onStartLog}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-colors hover:bg-[var(--terminal-surface-hover)]"
            style={{ backgroundColor: 'var(--terminal-surface)', color: 'var(--text-primary)', border: '1px solid var(--terminal-border)' }}
          >
            <ClipboardList className="w-4 h-4" />
            Log a previous break
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-4">
        <div className="rounded-lg p-3 sm:p-4 text-center" style={{ border: '1px solid var(--terminal-border)', backgroundColor: 'var(--terminal-surface)' }}>
          <p className="text-xl sm:text-2xl font-bold font-mono" style={{ color: 'var(--text-primary)' }}>{stats.totalBreaks}</p>
          <p className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider mt-1" style={{ color: 'var(--text-tertiary)' }}>Breaks</p>
        </div>
        <div className="rounded-lg p-3 sm:p-4 text-center" style={{ border: '1px solid var(--terminal-border)', backgroundColor: 'var(--terminal-surface)' }}>
          <p className="text-xl sm:text-2xl font-bold font-mono" style={{ color: 'var(--text-primary)' }}>{formatCurrency(stats.totalSpent)}</p>
          <p className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider mt-1" style={{ color: 'var(--text-tertiary)' }}>Total Spent</p>
        </div>

        {/* Avg vs Fair — descriptive. Over fair (positive) is red, under is green. */}
        <div className="rounded-lg p-3 sm:p-4 text-center" style={{ border: '1px solid var(--terminal-border)', backgroundColor: 'var(--terminal-surface)' }}>
          {stats.avgVsFair == null ? (
            <p className="text-xl sm:text-2xl font-bold font-mono" style={{ color: 'var(--text-disabled)' }}>—</p>
          ) : (
            <p
              className="text-xl sm:text-2xl font-bold font-mono"
              style={{ color: stats.avgVsFair >= 0 ? 'var(--signal-pass)' : 'var(--signal-buy)' }}
            >
              {stats.avgVsFair >= 0 ? '+' : ''}{(stats.avgVsFair * 100).toFixed(0)}%
            </p>
          )}
          <p className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider mt-1" style={{ color: 'var(--text-tertiary)' }}>
            {stats.avgVsFair == null ? 'Avg vs Fair' : stats.avgVsFair >= 0 ? 'Over Fair' : 'Under Fair'}
          </p>
          <p className="text-[9px] sm:text-[10px] mt-0.5" style={{ color: 'var(--text-disabled)' }}>
            {stats.avgVsFairSample === 0 ? 'no snapshots' : `across ${stats.avgVsFairSample} break${stats.avgVsFairSample === 1 ? '' : 's'}`}
          </p>
        </div>

        {/* Signal mix — what our model flagged at log time. */}
        <div className="rounded-lg p-3 sm:p-4 text-center" style={{ border: '1px solid var(--terminal-border)', backgroundColor: 'var(--terminal-surface)' }}>
          {stats.signalSample === 0 ? (
            <p className="text-base sm:text-lg font-bold font-mono" style={{ color: 'var(--text-disabled)' }}>—</p>
          ) : (
            <div className="flex items-center justify-center gap-1 sm:gap-1.5 text-sm sm:text-base font-bold font-mono whitespace-nowrap">
              <span style={{ color: 'var(--signal-buy)' }}>{stats.signalMix.BUY}B</span>
              <span style={{ color: 'var(--text-disabled)' }}>·</span>
              <span style={{ color: 'var(--signal-watch)' }}>{stats.signalMix.WATCH}W</span>
              <span style={{ color: 'var(--text-disabled)' }}>·</span>
              <span style={{ color: 'var(--signal-pass)' }}>{stats.signalMix.PASS}P</span>
            </div>
          )}
          <p className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider mt-1" style={{ color: 'var(--text-tertiary)' }}>Signal Mix</p>
          <p className="text-[9px] sm:text-[10px] mt-0.5" style={{ color: 'var(--text-disabled)' }}>
            {stats.signalSample === 0 ? 'no snapshots' : `of ${stats.signalSample} rated`}
          </p>
        </div>

        <div className="rounded-lg p-3 sm:p-4 text-center" style={{ border: '1px solid var(--terminal-border)', backgroundColor: 'var(--terminal-surface)' }}>
          <div className="flex items-center justify-center gap-1 sm:gap-2 text-base sm:text-lg font-bold font-mono whitespace-nowrap">
            <span style={{ color: 'var(--signal-buy)' }}>{stats.wins}W</span>
            <span style={{ color: 'var(--text-disabled)' }}>/</span>
            <span style={{ color: 'var(--signal-watch)' }}>{stats.mediocres}M</span>
            <span style={{ color: 'var(--text-disabled)' }}>/</span>
            <span style={{ color: 'var(--signal-pass)' }}>{stats.busts}B</span>
          </div>
          <p className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider mt-1" style={{ color: 'var(--text-tertiary)' }}>Record</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        {/* Time — horizontally scrollable on mobile so all six options stay reachable */}
        <div className="flex rounded-lg overflow-x-auto max-w-full" style={{ border: '1px solid var(--terminal-border)' }}>
          {TIME_OPTIONS.map(t => (
            <button
              key={t.value}
              onClick={() => setTimeFilter(t.value)}
              className="px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0"
              style={{
                backgroundColor: timeFilter === t.value ? 'var(--accent-blue)' : 'transparent',
                color: timeFilter === t.value ? 'white' : 'var(--text-tertiary)',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Platform */}
        <select
          value={platformFilter}
          onChange={e => setPlatformFilter(e.target.value as Platform | '')}
          className="rounded-lg border px-3 py-1.5 text-xs font-medium focus:outline-none"
          style={{ borderColor: 'var(--terminal-border)', backgroundColor: platformFilter ? 'rgba(127,168,201,0.1)' : 'transparent', color: platformFilter ? 'var(--accent-blue)' : 'var(--text-tertiary)' }}
        >
          <option value="">All Platforms</option>
          {PLATFORMS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>

        {/* Outcome */}
        <select
          value={outcomeFilter}
          onChange={e => setOutcomeFilter(e.target.value as BreakOutcome | '')}
          className="rounded-lg border px-3 py-1.5 text-xs font-medium focus:outline-none"
          style={{ borderColor: 'var(--terminal-border)', backgroundColor: outcomeFilter ? 'rgba(127,168,201,0.1)' : 'transparent', color: outcomeFilter ? 'var(--accent-blue)' : 'var(--text-tertiary)' }}
        >
          <option value="">All Outcomes</option>
          <option value="win">Win</option>
          <option value="mediocre">Mediocre</option>
          <option value="bust">Bust</option>
        </select>

        {hasFilters && (
          <button
            onClick={() => { setTimeFilter('all'); setPlatformFilter(''); setOutcomeFilter(''); }}
            className="text-xs font-medium underline"
            style={{ color: 'var(--text-tertiary)' }}
          >
            Clear
          </button>
        )}
      </div>

      {pending.length > 0 && (
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider mb-3" style={{ color: 'var(--text-tertiary)' }}>
            Pending — How did it go?
          </h2>
          <div className="space-y-3">
            {pending.map(b => (
              <PendingBreakCard key={b.id} brk={b} onComplete={onRefresh} />
            ))}
          </div>
        </div>
      )}

      {completed.length > 0 && (
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider mb-3" style={{ color: 'var(--text-tertiary)' }}>
            Completed
          </h2>
          <div className="space-y-3">
            {completed.map(b => (
              <CompletedBreakCard key={b.id} brk={b} onRefresh={onRefresh} />
            ))}
          </div>
        </div>
      )}

      {abandoned.length > 0 && (
        <AbandonedSection breaks={abandoned} onRefresh={onRefresh} />
      )}
    </div>
  );
}

// ── Abandoned ("Passed on") Section ───────────────────────────────────────────

// Breaks the user researched but didn't buy into. Collapsed by default — these
// are excluded from every stat, so they live in a quiet drawer the user can
// open to review or delete.
function AbandonedSection({ breaks, onRefresh }: { breaks: BreakRecord[]; onRefresh: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider"
        style={{ color: 'var(--text-tertiary)' }}
      >
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        Passed on ({breaks.length})
      </button>
      {open && (
        <div className="space-y-2 mt-3">
          {breaks.map(b => {
            const platformLabel = PLATFORMS.find(p => p.value === b.platform)?.label ?? b.platform;
            return (
              <div
                key={b.id}
                className="rounded-lg p-3 flex items-center justify-between opacity-70"
                style={{ border: '1px solid var(--terminal-border)', backgroundColor: 'var(--terminal-surface)' }}
              >
                <div>
                  <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {b.product?.name ?? 'Unknown Product'} — {(b.teams ?? []).join(', ') || '—'}
                  </p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
                    {formatCurrency(b.ask_price)} · {platformLabel} · {new Date(b.created_at).toLocaleDateString()}
                  </p>
                </div>
                <CardActions brk={b} onEdit={() => {}} onRefresh={onRefresh} hideEdit />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Edit / Delete affordances ─────────────────────────────────────────────────

// Pencil + trash icons for a break card header. Delete uses a two-click confirm
// (click trash → "Delete?" → confirm) so a stray tap can't wipe a logged break.
// All clicks stopPropagation because the pending card header is click-to-expand.
function CardActions({
  brk,
  onEdit,
  onRefresh,
  hideEdit = false,
}: {
  brk: BreakRecord;
  onEdit: () => void;
  onRefresh: () => void;
  hideEdit?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function handleDelete(e: React.MouseEvent) {
    e.stopPropagation();
    setDeleting(true);
    setErr(null);
    try {
      const res = await fetch(`/api/my-breaks/${brk.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      onRefresh();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to delete');
      setDeleting(false);
      setConfirming(false);
    }
  }

  if (confirming) {
    return (
      <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
        {err && <span className="text-[10px]" style={{ color: 'var(--signal-pass)' }}>{err}</span>}
        <button
          onClick={handleDelete}
          disabled={deleting}
          className="text-[11px] font-bold px-2 py-1 rounded disabled:opacity-40"
          style={{ backgroundColor: 'var(--signal-pass)', color: 'white' }}
        >
          {deleting ? 'Deleting…' : 'Delete?'}
        </button>
        <button
          onClick={e => { e.stopPropagation(); setConfirming(false); }}
          className="text-[11px] font-medium px-2 py-1 rounded"
          style={{ color: 'var(--text-tertiary)', border: '1px solid var(--terminal-border)' }}
        >
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
      {!hideEdit && (
        <button
          onClick={e => { e.stopPropagation(); onEdit(); }}
          className="p-1.5 rounded transition-colors hover:bg-[var(--terminal-bg)]"
          title="Edit break"
          aria-label="Edit break"
        >
          <Pencil className="w-3.5 h-3.5" style={{ color: 'var(--text-tertiary)' }} />
        </button>
      )}
      <button
        onClick={e => { e.stopPropagation(); setConfirming(true); }}
        className="p-1.5 rounded transition-colors hover:bg-[var(--terminal-bg)]"
        title="Delete break"
        aria-label="Delete break"
      >
        <Trash2 className="w-3.5 h-3.5" style={{ color: 'var(--text-tertiary)' }} />
      </button>
    </div>
  );
}

// Inline editor for a saved break. Edits ask price + platform always; outcome +
// notes when `withOutcome` (completed breaks). Server recomputes the snapshot
// signal/value when ask_price changes (pure, off the stored fair value).
function BreakEditForm({
  brk,
  withOutcome,
  onSaved,
  onCancel,
}: {
  brk: BreakRecord;
  withOutcome: boolean;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [askPrice, setAskPrice] = useState(String(brk.ask_price));
  const [platform, setPlatform] = useState<Platform>(brk.platform);
  const [platformOther, setPlatformOther] = useState(brk.platform_other ?? '');
  const [outcome, setOutcome] = useState<BreakOutcome | null>(brk.outcome);
  const [notes, setNotes] = useState(brk.outcome_notes ?? '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function handleSave() {
    const ask = parseFloat(askPrice);
    if (!Number.isFinite(ask) || ask <= 0) {
      setErr('Ask price must be a positive number');
      return;
    }
    setSaving(true);
    setErr(null);
    const body: Record<string, unknown> = {
      ask_price: ask,
      platform,
      platform_other: platform === 'other' ? (platformOther || null) : null,
    };
    if (withOutcome) {
      body.outcome = outcome;
      body.outcome_notes = notes || null;
    }
    try {
      const res = await fetch(`/api/my-breaks/${brk.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save');
      setSaving(false);
    }
  }

  return (
    <div className="px-4 pb-4 pt-3 border-t space-y-3" style={{ borderColor: 'var(--terminal-border)' }}>
      <p className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-tertiary)' }}>Edit break</p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-semibold mb-1" style={{ color: 'var(--text-tertiary)' }}>Ask Price</label>
          <input
            type="number"
            inputMode="decimal"
            value={askPrice}
            onChange={e => setAskPrice(e.target.value)}
            className="w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
            style={{ borderColor: 'var(--terminal-border)', backgroundColor: 'var(--terminal-bg)', color: 'var(--text-primary)' }}
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold mb-1" style={{ color: 'var(--text-tertiary)' }}>Platform</label>
          <select
            value={platform}
            onChange={e => setPlatform(e.target.value as Platform)}
            className="w-full rounded-lg border px-3 py-2 text-sm focus:outline-none"
            style={{ borderColor: 'var(--terminal-border)', backgroundColor: 'var(--terminal-bg)', color: 'var(--text-primary)' }}
          >
            {PLATFORMS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </div>
      </div>
      {platform === 'other' && (
        <input
          value={platformOther}
          onChange={e => setPlatformOther(e.target.value)}
          placeholder="Which platform?"
          className="w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          style={{ borderColor: 'var(--terminal-border)', backgroundColor: 'var(--terminal-bg)', color: 'var(--text-primary)' }}
        />
      )}

      {withOutcome && (
        <>
          <div>
            <label className="block text-[11px] font-semibold mb-1" style={{ color: 'var(--text-tertiary)' }}>Outcome</label>
            <div className="flex gap-2">
              {OUTCOME_OPTIONS.map(o => {
                const Icon = o.icon;
                const selected = outcome === o.value;
                return (
                  <button
                    key={o.value}
                    onClick={() => setOutcome(o.value)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all"
                    style={{
                      backgroundColor: selected ? `${o.color}20` : 'var(--terminal-bg)',
                      border: `2px solid ${selected ? o.color : 'var(--terminal-border)'}`,
                      color: selected ? o.color : 'var(--text-tertiary)',
                    }}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {o.label}
                  </button>
                );
              })}
            </div>
          </div>
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Notes (optional)"
            rows={2}
            className="w-full rounded-lg border px-3 py-2 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-blue-500"
            style={{ borderColor: 'var(--terminal-border)', backgroundColor: 'var(--terminal-bg)', color: 'var(--text-primary)' }}
          />
        </>
      )}

      {err && <p className="text-sm" style={{ color: 'var(--signal-pass)' }}>{err}</p>}
      <div className="flex gap-2">
        <button
          onClick={onCancel}
          className="px-4 py-2 rounded-lg text-sm font-semibold transition-all hover:opacity-80"
          style={{ backgroundColor: 'var(--terminal-bg)', color: 'var(--text-tertiary)', border: '1px solid var(--terminal-border)' }}
        >
          Cancel
        </button>
        <button
          onClick={handleSave}
          disabled={saving}
          className="flex-1 py-2 rounded-lg text-sm font-bold text-white transition-all hover:opacity-90 disabled:opacity-40"
          style={{ background: 'var(--gradient-blue)' }}
        >
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </div>
  );
}

// ── Pending Break Card ────────────────────────────────────────────────────────

function PendingBreakCard({ brk, onComplete }: { brk: BreakRecord; onComplete: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [outcome, setOutcome] = useState<BreakOutcome | null>(null);
  const [notes, setNotes] = useState('');
  const [analysisFeedback, setAnalysisFeedback] = useState<'helpful' | 'not_helpful' | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSavedMessage, setJustSavedMessage] = useState<string | null>(null);

  const [completeError, setCompleteError] = useState<string | null>(null);

  async function handleComplete() {
    if (!outcome) return;
    setSaving(true);
    setCompleteError(null);
    try {
      const res = await fetch(`/api/my-breaks/${brk.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outcome, outcomeNotes: notes || null, analysisFeedback }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      // Surface a brief "saved" confirmation that names what changed, so the
      // user sees the loop closed before the card disappears from the list.
      setJustSavedMessage(
        analysisFeedback
          ? 'Saved — your record + take feedback are in.'
          : 'Saved — your win/bust record updated.',
      );
      window.setTimeout(() => onComplete(), 1200);
    } catch (err) {
      setCompleteError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  async function handleDidntBuyIn() {
    setSaving(true);
    setCompleteError(null);
    try {
      const res = await fetch(`/api/my-breaks/${brk.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ abandon: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      onComplete();
    } catch (err) {
      setCompleteError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  const platformLabel = PLATFORMS.find(p => p.value === brk.platform)?.label ?? brk.platform;

  return (
    <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--terminal-border)', backgroundColor: 'var(--terminal-surface)' }}>
      <div className="p-4 flex items-center justify-between cursor-pointer" onClick={() => !editing && setExpanded(!expanded)}>
        <div>
          <p className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
            <span>{brk.product?.name ?? 'Unknown Product'} — {(brk.teams ?? []).join(', ') || '—'}</span>
            {brk.is_test && (
              <span
                className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded tracking-wide shrink-0"
                style={{ backgroundColor: 'rgba(168,144,96,0.15)', color: 'var(--signal-watch)' }}
                title="Test break — excluded from analytics"
              >
                Test
              </span>
            )}
          </p>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            {formatCurrency(brk.ask_price)} · {summarizeFormatMix(brk.formats ?? { hobby: 0, bd: 0, jumbo: 0 })} · {platformLabel} · {new Date(brk.created_at).toLocaleDateString()}
          </p>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          {brk.snapshot_signal && (
            <span className="text-xs font-bold px-2 py-1 rounded" style={{ color: signalColors[brk.snapshot_signal], backgroundColor: `${signalColors[brk.snapshot_signal]}15` }}>
              {brk.snapshot_signal && signalLabel(brk.snapshot_signal)}
            </span>
          )}
          <span className="text-xs font-semibold px-2 py-1 rounded hidden sm:inline" style={{ backgroundColor: 'rgba(168,144,96,0.15)', color: 'var(--signal-watch)' }}>
            Pending
          </span>
          <CardActions brk={brk} onEdit={() => { setEditing(true); setExpanded(false); }} onRefresh={onComplete} />
          <ChevronDown className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} style={{ color: 'var(--text-tertiary)' }} />
        </div>
      </div>
      {editing && (
        <BreakEditForm
          brk={brk}
          withOutcome={false}
          onSaved={() => { setEditing(false); onComplete(); }}
          onCancel={() => setEditing(false)}
        />
      )}
      {!editing && expanded && (
        <div className="px-4 pb-4 pt-2 border-t space-y-4" style={{ borderColor: 'var(--terminal-border)' }}>
          {brk.snapshot_analysis && (
            <p className="text-sm italic pl-3 border-l-2" style={{ color: 'var(--text-secondary)', borderColor: 'var(--accent-blue)' }}>
              {brk.snapshot_analysis}
            </p>
          )}
          <div>
            <p className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-tertiary)' }}>How did it go?</p>
            <p className="text-[11px] mb-2 leading-relaxed" style={{ color: 'var(--text-tertiary)' }}>
              Logged outcomes sharpen the model on your favorite formats.
            </p>
            <div className="flex gap-2">
              {OUTCOME_OPTIONS.map(o => {
                const Icon = o.icon;
                const selected = outcome === o.value;
                return (
                  <button
                    key={o.value}
                    onClick={() => setOutcome(o.value)}
                    className="flex-1 flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-bold transition-all"
                    style={{
                      backgroundColor: selected ? `${o.color}20` : 'var(--terminal-bg)',
                      border: `2px solid ${selected ? o.color : 'var(--terminal-border)'}`,
                      color: selected ? o.color : 'var(--text-tertiary)',
                    }}
                  >
                    <Icon className="w-4 h-4" />
                    {o.label}
                  </button>
                );
              })}
            </div>
          </div>
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Notes (optional) — what did you pull? How do you feel about it?"
            rows={2}
            className="w-full rounded-lg border px-3 py-2 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-blue-500"
            style={{ borderColor: 'var(--terminal-border)', backgroundColor: 'var(--terminal-bg)', color: 'var(--text-primary)' }}
          />
          {/* Analysis feedback */}
          {brk.snapshot_analysis && (
            <div>
              <p className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-tertiary)' }}>Was our take helpful?</p>
              <p className="text-[11px] mb-2 leading-relaxed" style={{ color: 'var(--text-tertiary)' }}>
                Helps us calibrate BUY/WATCH/PASS for breaks like this.
              </p>
              <div className="flex gap-2">
                {([
                  { value: 'helpful' as const, label: 'Yes', emoji: '👍' },
                  { value: 'not_helpful' as const, label: 'No', emoji: '👎' },
                ] as const).map(o => {
                  const selected = analysisFeedback === o.value;
                  return (
                    <button
                      key={o.value}
                      onClick={() => setAnalysisFeedback(selected ? null : o.value)}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-all"
                      style={{
                        backgroundColor: selected ? 'rgba(127,168,201,0.15)' : 'var(--terminal-bg)',
                        border: `1px solid ${selected ? 'var(--accent-blue)' : 'var(--terminal-border)'}`,
                        color: selected ? 'var(--accent-blue)' : 'var(--text-tertiary)',
                      }}
                    >
                      <span>{o.emoji}</span> {o.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {completeError && (
            <p className="text-sm" style={{ color: 'var(--signal-pass)' }}>{completeError}</p>
          )}
          {justSavedMessage && (
            <p className="text-sm flex items-center gap-1.5" style={{ color: 'var(--signal-buy)' }}>
              <Check className="w-3.5 h-3.5" />
              {justSavedMessage}
            </p>
          )}
          <div className="flex gap-3">
            <button
              onClick={handleDidntBuyIn}
              disabled={saving}
              className="px-4 py-2.5 rounded-lg text-sm font-semibold transition-all hover:opacity-80 disabled:opacity-40"
              style={{ backgroundColor: 'var(--terminal-bg)', color: 'var(--text-tertiary)', border: '1px solid var(--terminal-border)' }}
            >
              Didn{"'"}t buy in
            </button>
            <button
              onClick={handleComplete}
              disabled={!outcome || saving}
              className="flex-1 py-2.5 rounded-lg text-sm font-bold text-white transition-all hover:opacity-90 disabled:opacity-40"
              style={{ background: 'var(--gradient-blue)' }}
            >
              {saving ? 'Saving…' : 'Complete Break'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Completed Break Card ──────────────────────────────────────────────────────

function CompletedBreakCard({ brk, onRefresh }: { brk: BreakRecord; onRefresh: () => void }) {
  const [editing, setEditing] = useState(false);
  const outcomeOpt = OUTCOME_OPTIONS.find(o => o.value === brk.outcome);
  const platformLabel = PLATFORMS.find(p => p.value === brk.platform)?.label ?? brk.platform;

  return (
    <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--terminal-border)', backgroundColor: 'var(--terminal-surface)' }}>
      <div className="p-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <span>{brk.product?.name ?? 'Unknown Product'} — {(brk.teams ?? []).join(', ') || '—'}</span>
              {brk.is_test && (
                <span
                  className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded tracking-wide shrink-0"
                  style={{ backgroundColor: 'rgba(168,144,96,0.15)', color: 'var(--signal-watch)' }}
                  title="Test break — excluded from analytics"
                >
                  Test
                </span>
              )}
            </p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
              {formatCurrency(brk.ask_price)} · {summarizeFormatMix(brk.formats ?? { hobby: 0, bd: 0, jumbo: 0 })} · {platformLabel} · {new Date(brk.created_at).toLocaleDateString()}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {brk.snapshot_signal && (
              <span className="text-xs font-mono" style={{ color: signalColors[brk.snapshot_signal] }}>
                {brk.snapshot_signal && signalLabel(brk.snapshot_signal)}
              </span>
            )}
            {outcomeOpt && (
              <span className="text-xs font-bold px-2 py-1 rounded" style={{ backgroundColor: `${outcomeOpt.color}15`, color: outcomeOpt.color }}>
                {outcomeOpt.label}
              </span>
            )}
            <CardActions brk={brk} onEdit={() => setEditing(true)} onRefresh={onRefresh} />
          </div>
        </div>
        {!editing && brk.outcome_notes && (
          <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)' }}>{brk.outcome_notes}</p>
        )}
      </div>
      {editing && (
        <BreakEditForm
          brk={brk}
          withOutcome
          onSaved={() => { setEditing(false); onRefresh(); }}
          onCancel={() => setEditing(false)}
        />
      )}
    </div>
  );
}

// ── Break Form (New + Log Previous) ──────────────────────────────────────────

function BreakForm({
  mode,
  products,
  prefill,
  onSaved,
  onCancel,
}: {
  mode: 'new' | 'log';
  products: Product[];
  prefill?: BreakFormPrefill;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const prefillHasFormat = !!prefill && (prefill.formats.hobby > 0 || prefill.formats.bd > 0 || prefill.formats.jumbo > 0);
  const [productId, setProductId] = useState(prefill?.productId ?? '');
  const [allPlayers, setAllPlayers] = useState<PlayerOption[]>([]);
  const [selectedTeams, setSelectedTeams] = useState<string[]>(prefill?.teams ?? []);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
  const [playerSearch, setPlayerSearch] = useState('');
  const [cases, setCases] = useState<{ hobby: number; bd: number; jumbo: number }>(
    prefillHasFormat ? prefill!.formats : { hobby: 1, bd: 0, jumbo: 0 },
  );
  const [askPrice, setAskPrice] = useState(prefill?.askPrice ?? '');
  const [platform, setPlatform] = useState<Platform | ''>('');
  const [platformOther, setPlatformOther] = useState('');
  const [outcome, setOutcome] = useState<BreakOutcome | null>(null);
  const [outcomeNotes, setOutcomeNotes] = useState('');
  // Test-break flag — keeps dry-run / demo breaks out of Market Delta + analytics.
  // Sticky per device (testers log many in a row) via localStorage; read after
  // mount to avoid a hydration mismatch.
  const [isTest, setIsTest] = useState(false);
  useEffect(() => {
    if (typeof window !== 'undefined' && localStorage.getItem('breakiq_break_is_test') === '1') {
      setIsTest(true);
    }
  }, []);
  function toggleTest(v: boolean) {
    setIsTest(v);
    if (typeof window !== 'undefined') localStorage.setItem('breakiq_break_is_test', v ? '1' : '0');
  }

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null);

  // CSV import (log mode only)
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportError(null);
    setImportSuccess(null);
    try {
      const text = await file.text();
      const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
      if (lines.length < 2) throw new Error('CSV must have a header row and at least one data row');
      const rows = lines.slice(1).map(line => {
        const cols: string[] = [];
        let current = '';
        let inQuotes = false;
        for (const ch of line) {
          if (ch === '"') { inQuotes = !inQuotes; continue; }
          if (ch === ',' && !inQuotes) { cols.push(current.trim()); current = ''; continue; }
          current += ch;
        }
        cols.push(current.trim());
        return cols;
      });
      let imported = 0;
      for (const row of rows) {
        // Columns: Product Name, Year, Teams (semicolon-sep), Hobby Cases,
        // BD Cases, Jumbo Cases, Ask Price, Platform, Outcome, Notes
        const [productName, , teamsCell, hobbyCases, bdCases, jumboCases, askPrice, platform, outcome, notes] = row;
        if (!productName || !teamsCell || !askPrice) continue;
        const matchedProduct = products.find(p =>
          p.name.toLowerCase().includes(productName.toLowerCase()) ||
          productName.toLowerCase().includes(p.name.toLowerCase())
        );
        if (!matchedProduct) continue;
        const teams = teamsCell.split(';').map(t => t.trim()).filter(Boolean);
        if (teams.length === 0) continue;
        const formats = {
          hobby: Math.max(0, parseInt(hobbyCases) || 0),
          bd:    Math.max(0, parseInt(bdCases)    || 0),
          jumbo: Math.max(0, parseInt(jumboCases) || 0),
        };
        if (formats.hobby + formats.bd + formats.jumbo === 0) continue;
        const validPlatform = PLATFORMS.find(p => p.value === platform)?.value ?? 'other';
        const validOutcome = (['win', 'mediocre', 'bust'] as const).find(o => o === outcome) ?? null;
        const res = await fetch('/api/my-breaks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: validOutcome ? 'log' : 'new',
            productId: matchedProduct.id,
            teams,
            formats,
            askPrice: parseFloat(askPrice),
            platform: validPlatform,
            outcome: validOutcome,
            outcomeNotes: notes || undefined,
          }),
        });
        if (res.ok) imported++;
      }
      setImportSuccess(`Imported ${imported} of ${rows.length} breaks`);
      onSaved();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  // Reset the team/player selection when the product CHANGES — but not on the
  // initial mount, so a prefilled selection (from the analyzer's "Log this
  // break" CTA) survives. allPlayers always reloads for the current product.
  const productHydratedRef = useRef(false);
  useEffect(() => {
    if (productHydratedRef.current) {
      setSelectedTeams([]);
      setSelectedPlayerIds([]);
    }
    productHydratedRef.current = true;
    setAllPlayers([]);
    if (!productId) return;
    supabase
      .from('player_products')
      .select('id, player:players(name, team, is_rookie)')
      .eq('product_id', productId)
      .eq('insert_only', false)
      .then(({ data }) => {
        const rows = ((data ?? []) as unknown as PlayerProductQueryRow[])
          .map(r => r.player ? { id: r.id, name: r.player.name, team: r.player.team, is_rookie: r.player.is_rookie } : null)
          .filter((r): r is PlayerOption => !!r && !!r.team);
        rows.sort((a, b) => a.name.localeCompare(b.name));
        setAllPlayers(rows);
      });
  }, [productId]);

  const selectedProduct = products.find(p => p.id === productId);

  const teams = useMemo(() => {
    return Array.from(new Set(allPlayers.map(p => p.team))).sort();
  }, [allPlayers]);

  const availableFormats = useMemo<BreakFormat[]>(() => {
    if (!selectedProduct) return [];
    return FORMAT_DEFS
      .map(f => f.key)
      .filter(k => effectiveCaseCost(selectedProduct, k) != null);
  }, [selectedProduct]);

  // Reset format counts when product changes — first available format = 1.
  useEffect(() => {
    if (!availableFormats.length) {
      setCases({ hobby: 0, bd: 0, jumbo: 0 });
      return;
    }
    const fresh: { hobby: number; bd: number; jumbo: number } = { hobby: 0, bd: 0, jumbo: 0 };
    fresh[availableFormats[0]] = 1;
    setCases(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availableFormats.join(',')]);

  const filteredPlayers = useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    const teamSet = new Set(selectedTeams);
    return allPlayers
      .filter(p => !selectedPlayerIds.includes(p.id))
      .filter(p => !teamSet.has(p.team))
      .filter(p => !q || p.name.toLowerCase().includes(q) || p.team.toLowerCase().includes(q))
      .slice(0, 8);
  }, [allPlayers, playerSearch, selectedPlayerIds, selectedTeams]);

  const totalCases = cases.hobby + cases.bd + cases.jumbo;
  const hasSelection = selectedTeams.length > 0 || selectedPlayerIds.length > 0;
  const canSubmit = productId && hasSelection && askPrice && platform && totalCases > 0 && !submitting
    && (mode === 'new' || outcome);

  function toggleTeam(t: string) {
    setSelectedTeams(prev => prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t]);
  }
  function addPlayer(id: string) {
    setSelectedPlayerIds(prev => prev.includes(id) ? prev : [...prev, id]);
    setPlayerSearch('');
  }
  function removePlayer(id: string) {
    setSelectedPlayerIds(prev => prev.filter(x => x !== id));
  }

  async function handleSubmit() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/my-breaks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          productId,
          teams: selectedTeams,
          extraPlayerProductIds: selectedPlayerIds,
          formats: cases,
          askPrice: parseFloat(askPrice),
          platform,
          platformOther: platform === 'other' ? platformOther : undefined,
          outcome: mode === 'log' ? outcome : undefined,
          outcomeNotes: mode === 'log' && outcomeNotes ? outcomeNotes : undefined,
          isTest,
        }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);

      // New-mode breaks are saved `pending` server-side. Don't bounce back to
      // the list — show the verdict we just computed (and threw away before)
      // so the user sees what they're buying into before navigating away.
      if (mode === 'new' && data.analysis) {
        setAnalysisResult(data.analysis);
        setSubmitting(false);
        return;
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
      setSubmitting(false);
    }
  }

  // Post-save verdict gate (new mode). The break is already saved `pending`;
  // this is a pure render switch so the user reads the analysis before leaving.
  if (analysisResult) {
    return (
      <div className="max-w-xl mx-auto space-y-4">
        <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--terminal-border)', backgroundColor: 'var(--terminal-surface)' }}>
          <div className="h-1" style={{ background: 'var(--gradient-blue)' }} />
          <div className="p-6">
            <div className="flex items-center gap-2 mb-1">
              <Check className="w-5 h-5" style={{ color: 'var(--signal-buy)' }} />
              <h2 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>Saved to My Breaks</h2>
            </div>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              Here&rsquo;s our take. Come back after the break to log how it went.
            </p>
          </div>
        </div>

        <AnalysisResultPanel result={analysisResult} productId={productId} />

        <button
          onClick={onSaved}
          className="w-full px-4 py-3 rounded-lg text-sm font-semibold transition-all hover:opacity-90"
          style={{ background: 'var(--gradient-blue)', color: 'white' }}
        >
          Done — back to My Breaks
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto">
      <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--terminal-border)', backgroundColor: 'var(--terminal-surface)' }}>
        <div className="h-1" style={{ background: mode === 'new' ? 'var(--gradient-blue)' : 'var(--gradient-green)' }} />
        <div className="p-6 space-y-5">
          <div>
            <h2 className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
              {mode === 'new' ? "I'm About to Break" : 'Log a Previous Break'}
            </h2>
            <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
              {mode === 'new'
                ? "We'll run a live analysis and save it. Come back after to log how it went."
                : 'Record a break you already did, or import from a CSV.'}
            </p>
          </div>

          {/* CSV Import zone (log mode only) */}
          {mode === 'log' && (
            <div
              className="border-2 border-dashed rounded-lg p-5 text-center"
              style={{ borderColor: 'var(--terminal-border)' }}
              onDrop={e => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file && file.name.endsWith('.csv')) {
                  const dt = new DataTransfer();
                  dt.items.add(file);
                  if (fileInputRef.current) {
                    fileInputRef.current.files = dt.files;
                    fileInputRef.current.dispatchEvent(new Event('change', { bubbles: true }));
                  }
                }
              }}
              onDragOver={e => e.preventDefault()}
            >
              <Upload className="w-8 h-8 mx-auto mb-2 opacity-30" style={{ color: 'var(--text-secondary)' }} />
              <p className="text-sm font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                {importing ? 'Importing…' : 'Import from CSV'}
              </p>
              <p className="text-xs mb-3" style={{ color: 'var(--text-tertiary)' }}>
                Drop a file here or click to browse.{' '}
                <button onClick={() => downloadImportTemplate()} className="underline" style={{ color: 'var(--accent-blue)' }}>
                  Download template
                </button>
              </p>
              <label
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-all hover:opacity-80"
                style={{ backgroundColor: 'var(--terminal-bg)', color: 'var(--text-secondary)', border: '1px solid var(--terminal-border)' }}
              >
                <Upload className="w-4 h-4" /> Choose File
                <input ref={fileInputRef} type="file" accept=".csv" className="hidden" onChange={handleImport} disabled={importing} />
              </label>
              {importError && <p className="text-xs mt-2" style={{ color: 'var(--signal-pass)' }}>{importError}</p>}
              {importSuccess && <p className="text-xs mt-2" style={{ color: 'var(--signal-buy)' }}>{importSuccess}</p>}
            </div>
          )}

          <div className="relative flex items-center gap-3" style={{ color: 'var(--text-tertiary)' }}>
            {mode === 'log' && (
              <>
                <div className="flex-1 border-t" style={{ borderColor: 'var(--terminal-border)' }} />
                <span className="text-xs font-medium">or log one break</span>
                <div className="flex-1 border-t" style={{ borderColor: 'var(--terminal-border)' }} />
              </>
            )}
          </div>

          {/* Product */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-tertiary)' }}>Product</label>
            <select
              value={productId}
              onChange={e => setProductId(e.target.value)}
              className="w-full rounded-lg border px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
              style={{ borderColor: 'var(--terminal-border)', backgroundColor: 'var(--terminal-bg)', color: 'var(--text-primary)' }}
            >
              <option value="">Select product…</option>
              {products.map(p => <option key={p.id} value={p.id}>{p.year} {p.name}</option>)}
            </select>
          </div>

          {/* Format mix — three counters, only shown for formats this product supports */}
          {selectedProduct && availableFormats.length > 0 && (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-tertiary)' }}>
                Format mix
                <InfoTip text="How many cases of each break type (Hobby / Jumbo / Breaker's Delight)." />
              </label>
              <div className="grid grid-cols-3 gap-2">
                {FORMAT_DEFS.map(({ key, label }) => {
                  const cost = effectiveCaseCost(selectedProduct, key);
                  const disabled = cost == null;
                  return (
                    <div
                      key={key}
                      className="rounded-lg border p-2"
                      style={{
                        borderColor: 'var(--terminal-border)',
                        backgroundColor: 'var(--terminal-bg)',
                        opacity: disabled ? 0.4 : 1,
                      }}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] font-bold uppercase" style={{ color: 'var(--text-tertiary)' }}>{label}</span>
                        <span className="text-[9px] font-mono" style={{ color: 'var(--text-tertiary)' }}>
                          {cost != null ? formatCurrency(cost) : 'n/a'}
                        </span>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={50}
                        value={cases[key]}
                        disabled={disabled}
                        onChange={e => setCases(prev => ({ ...prev, [key]: Math.max(0, Math.min(50, parseInt(e.target.value) || 0)) }))}
                        className="w-full rounded border px-2 py-1 text-sm font-mono text-center focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-40"
                        style={{ borderColor: 'var(--terminal-border)', backgroundColor: 'var(--terminal-surface)', color: 'var(--text-primary)' }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Teams (multi-select chips) */}
          {selectedProduct && (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-tertiary)' }}>Teams / PYT</label>
              {teams.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>Loading teams…</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {teams.map(t => (
                    <TeamChip
                      key={t}
                      team={t}
                      sport={selectedProduct.sport?.name}
                      selected={selectedTeams.includes(t)}
                      onClick={() => toggleTeam(t)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Specific player slots (optional) */}
          {selectedProduct && (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-tertiary)' }}>
                Player Slots - PTP <span className="font-normal opacity-60">(Optional)</span>
              </label>
              {selectedPlayerIds.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2">
                  {selectedPlayerIds.map(id => {
                    const p = allPlayers.find(x => x.id === id);
                    if (!p) return null;
                    return (
                      <span
                        key={id}
                        className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full text-xs font-semibold border"
                        style={{
                          backgroundColor: 'rgba(127,168,201,0.12)',
                          color: 'var(--text-primary)',
                          borderColor: 'rgba(127,168,201,0.4)',
                        }}
                      >
                        {p.name}
                        <span className="opacity-60 text-[10px] font-normal">{p.team}</span>
                        <button
                          onClick={() => removePlayer(id)}
                          className="w-4 h-4 inline-flex items-center justify-center rounded-full transition-opacity hover:opacity-70"
                          style={{ backgroundColor: 'rgba(255,255,255,0.08)' }}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none" style={{ color: 'var(--text-tertiary)' }} />
                <input
                  type="text"
                  placeholder="Search by player name or team…"
                  value={playerSearch}
                  onChange={e => setPlayerSearch(e.target.value)}
                  className="w-full rounded-lg border pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                  style={{ borderColor: 'var(--terminal-border)', backgroundColor: 'var(--terminal-bg)', color: 'var(--text-primary)' }}
                />
              </div>
              {playerSearch.trim().length > 0 && filteredPlayers.length > 0 && (
                <div className="mt-2 border rounded-lg overflow-hidden" style={{ borderColor: 'var(--terminal-border)' }}>
                  {filteredPlayers.map(p => (
                    <button
                      key={p.id}
                      onClick={() => addPlayer(p.id)}
                      className="w-full flex items-center justify-between px-3 py-2 text-sm hover:opacity-80 transition-opacity border-b last:border-b-0"
                      style={{ backgroundColor: 'var(--terminal-bg)', borderColor: 'var(--terminal-border)', color: 'var(--text-primary)' }}
                    >
                      <span className="flex items-center gap-2">
                        <Plus className="w-3 h-3 opacity-60" />
                        <span>{p.name}</span>
                        {p.is_rookie && (
                          <span className="text-[9px] px-1 py-0.5 rounded font-bold" style={{ backgroundColor: 'var(--accent-blue)', color: 'white' }}>RC</span>
                        )}
                      </span>
                      <span className="text-[10px] uppercase" style={{ color: 'var(--text-tertiary)' }}>{p.team}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Asking price */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-tertiary)' }}>
              {mode === 'new' ? 'What are you about to pay?' : 'What did you pay?'}
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono" style={{ color: 'var(--text-tertiary)' }}>$</span>
              <input
                type="number"
                placeholder="0"
                value={askPrice}
                onChange={e => setAskPrice(e.target.value)}
                className="w-full rounded-lg border pl-7 pr-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                style={{ borderColor: 'var(--terminal-border)', backgroundColor: 'var(--terminal-bg)', color: 'var(--text-primary)' }}
              />
            </div>
          </div>

          {/* Platform */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-tertiary)' }}>Where?</label>
            <select
              value={platform}
              onChange={e => setPlatform(e.target.value as Platform)}
              className="w-full rounded-lg border px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
              style={{ borderColor: 'var(--terminal-border)', backgroundColor: 'var(--terminal-bg)', color: 'var(--text-primary)' }}
            >
              <option value="">Select platform…</option>
              {PLATFORMS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
            {platform === 'other' && (
              <input
                type="text"
                placeholder="Where was this break?"
                value={platformOther}
                onChange={e => setPlatformOther(e.target.value)}
                className="w-full mt-2 rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                style={{ borderColor: 'var(--terminal-border)', backgroundColor: 'var(--terminal-bg)', color: 'var(--text-primary)' }}
              />
            )}
          </div>

          {/* Outcome (log mode only) */}
          {mode === 'log' && (
            <>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--text-tertiary)' }}>How did it go?</label>
                <div className="flex gap-2">
                  {OUTCOME_OPTIONS.map(o => {
                    const Icon = o.icon;
                    const selected = outcome === o.value;
                    return (
                      <button
                        key={o.value}
                        onClick={() => setOutcome(o.value)}
                        className="flex-1 flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-bold transition-all"
                        style={{
                          backgroundColor: selected ? `${o.color}20` : 'var(--terminal-bg)',
                          border: `2px solid ${selected ? o.color : 'var(--terminal-border)'}`,
                          color: selected ? o.color : 'var(--text-tertiary)',
                        }}
                      >
                        <Icon className="w-4 h-4" />
                        {o.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <textarea
                value={outcomeNotes}
                onChange={e => setOutcomeNotes(e.target.value)}
                placeholder="Notes (optional) — what did you pull?"
                rows={2}
                className="w-full rounded-lg border px-3 py-2 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-blue-500"
                style={{ borderColor: 'var(--terminal-border)', backgroundColor: 'var(--terminal-bg)', color: 'var(--text-primary)' }}
              />
            </>
          )}

          {/* Test-break flag — keeps dry-run / demo breaks out of Market Delta
              + analytics. Sticky per device so testers don't re-toggle each time. */}
          <label
            className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 cursor-pointer select-none"
            style={{
              borderColor: isTest ? 'var(--signal-watch)' : 'var(--terminal-border)',
              backgroundColor: 'var(--terminal-bg)',
            }}
          >
            <div className="min-w-0">
              <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Test break
              </div>
              <div className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
                Dry run with placeholder numbers — kept out of pricing analytics.
              </div>
            </div>
            <input
              type="checkbox"
              checked={isTest}
              onChange={e => toggleTest(e.target.checked)}
              className="h-4 w-4 shrink-0 cursor-pointer"
            />
          </label>

          {error && (
            <p className="text-sm" style={{ color: 'var(--signal-pass)' }}>{error}</p>
          )}

          <div className="flex gap-3">
            <button
              onClick={onCancel}
              className="flex-1 py-2.5 rounded-lg text-sm font-semibold transition-all"
              style={{ backgroundColor: 'var(--terminal-bg)', color: 'var(--text-secondary)', border: '1px solid var(--terminal-border)' }}
            >
              Cancel
            </button>
            <button
              onClick={handleSubmit}
              disabled={!canSubmit}
              className="flex-1 py-2.5 rounded-lg text-sm font-bold text-white transition-all hover:opacity-90 disabled:opacity-40 flex items-center justify-center gap-2"
              style={{ background: 'var(--gradient-blue)' }}
            >
              {submitting ? 'Saving…' : (
                mode === 'new'
                  ? <><Sparkles className="w-4 h-4" /> Analyze & Save</>
                  : 'Save Break'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
