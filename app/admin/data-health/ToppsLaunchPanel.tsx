import { FileText, ChevronRight, AlertTriangle, ExternalLink } from 'lucide-react';
import type { StaleChecklist } from '@/lib/topps-launches';

// Topps' own odds + checklist PDFs, from launches.topps.com.
//
// Two jobs in one panel, because they are two readings of the same feed:
//   1. STALE  — Topps published a checklist AFTER we built our variant set
//               for a product we carry. A prompt to go look.
//   2. FEED   — what Topps has published lately, including for products we
//               don't carry yet (those are onboarding material).
//
// Deliberately NOT an alert. Topps republishes for corrections, additions and
// formatting alike and says which nowhere, so this cannot distinguish "12 new
// autos were added" from "they fixed a typo". It points; a human decides.

const ROW_CAP = 40;

export interface ToppsDocRow {
  url: string;
  doc_type: string;
  label: string | null;
  launch_title: string | null;
  published_at: string | null;
  matched_product_id: string | null;
  product_name: string | null;
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  return iso.slice(0, 10);
}

export default function ToppsLaunchPanel({
  stale,
  recent,
  totals,
  uncheckable,
}: {
  stale: StaleChecklist[];
  recent: ToppsDocRow[];
  totals: { docs: number; odds: number; checklists: number; matched: number };
  /** Matched checklists with no publish date — see countUncheckableChecklists. */
  uncheckable: number;
}) {
  const activeStale = stale.filter(s => s.isActive);

  return (
    <details
      className="group rounded-xl overflow-hidden"
      style={{ border: '1px solid var(--terminal-border)', backgroundColor: 'var(--terminal-surface)' }}
      open={activeStale.length > 0}
    >
      <summary className="px-4 py-3 flex items-start justify-between gap-4 cursor-pointer select-none list-none hover:bg-[var(--terminal-surface-hover)]">
        <div>
          <h2
            className="text-sm font-bold flex items-center gap-2"
            style={{ color: 'var(--text-primary)' }}
          >
            <ChevronRight
              className="w-3.5 h-3.5 transition-transform group-open:rotate-90"
              style={{ color: 'var(--text-tertiary)' }}
            />
            <FileText className="w-4 h-4" />
            Topps odds &amp; checklists
            {activeStale.length > 0 && (
              <span
                className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                style={{ backgroundColor: 'var(--signal-pass)', color: '#fff' }}
              >
                {activeStale.length} possibly stale
              </span>
            )}
          </h2>
          <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
            {totals.docs} documents from launches.topps.com · {totals.checklists} checklists ·{' '}
            {totals.odds} odds · {totals.matched} matched to a product we carry
          </p>
        </div>
      </summary>

      <div className="px-4 pb-4 space-y-5">
        {/* ---- staleness ------------------------------------------------- */}
        <div className="space-y-2">
          <h3 className="text-xs font-semibold pt-3" style={{ color: 'var(--text-primary)' }}>
            Checklist newer than our variant set
          </h3>
          {stale.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>
              Nothing flagged. Every matched product&apos;s variant set is newer than the newest
              checklist Topps has published for it.
            </p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr style={{ color: 'var(--text-tertiary)' }}>
                  <th className="text-left font-medium py-1">Product</th>
                  <th className="text-left font-medium py-1">Topps published</th>
                  <th className="text-left font-medium py-1">Our variants built</th>
                  <th className="text-right font-medium py-1">Behind</th>
                  <th className="text-right font-medium py-1">Variants</th>
                  <th className="text-left font-medium py-1 pl-3">PDF</th>
                </tr>
              </thead>
              <tbody>
                {stale.map(s => (
                  <tr key={s.productId} style={{ color: 'var(--text-secondary)' }}>
                    <td className="py-1">
                      <span style={{ color: 'var(--text-primary)' }}>{s.productName}</span>
                      {!s.isActive && (
                        <span className="ml-1.5" style={{ color: 'var(--text-tertiary)' }}>
                          · inactive
                        </span>
                      )}
                    </td>
                    <td className="py-1 tabular-nums">{fmtDate(s.publishedAt)}</td>
                    <td className="py-1 tabular-nums">{fmtDate(s.variantsBuiltAt)}</td>
                    <td
                      className="py-1 text-right tabular-nums"
                      style={{ color: s.isActive ? 'var(--signal-pass)' : 'var(--text-tertiary)' }}
                    >
                      {s.daysBehind}d
                    </td>
                    <td className="py-1 text-right tabular-nums">
                      {s.variantCount.toLocaleString()}
                    </td>
                    <td className="py-1 pl-3">
                      <a
                        href={s.docUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 hover:underline"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        open <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {uncheckable > 0 && (
            <p className="text-[11px]" style={{ color: 'var(--signal-watch)' }}>
              {uncheckable} matched checklist{uncheckable === 1 ? '' : 's'} cannot be checked —
              the host publishes no timestamp. Only cdn.shopify.com carries a{' '}
              <code>?v=</code>; HTTP <code>Last-Modified</code> was rejected as a fallback
              because contentstack returns the CDN cache time, not the publish time.
            </p>
          )}
          <p
            className="text-[11px] flex items-start gap-1.5 pt-1"
            style={{ color: 'var(--text-tertiary)' }}
          >
            <AlertTriangle className="w-3 h-3 shrink-0 mt-px" />
            <span>
              A prompt to check, not proof of a defect. Topps republishes for corrections,
              additions and formatting alike and never says which. &quot;Our variants built&quot;
              is <code>max(player_product_variants.created_at)</code>, which a re-hydrate or
              re-match also bumps — so this <em>under</em>-reports rather than over-reports.
            </span>
          </p>
        </div>

        {/* ---- recent feed ------------------------------------------------ */}
        <div className="space-y-2">
          <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            Recently published
          </h3>
          <table className="w-full text-xs">
            <thead>
              <tr style={{ color: 'var(--text-tertiary)' }}>
                <th className="text-left font-medium py-1 w-[14%]">Published</th>
                <th className="text-left font-medium py-1 w-[10%]">Type</th>
                <th className="text-left font-medium py-1 w-[38%]">Launch</th>
                <th className="text-left font-medium py-1 w-[30%]">Our product</th>
                <th className="text-left font-medium py-1 w-[8%]">PDF</th>
              </tr>
            </thead>
            <tbody>
              {recent.slice(0, ROW_CAP).map(d => (
                <tr key={d.url} style={{ color: 'var(--text-secondary)' }}>
                  <td className="py-1 tabular-nums">{fmtDate(d.published_at)}</td>
                  <td className="py-1">
                    <span
                      style={{
                        color:
                          d.doc_type === 'odds'
                            ? 'var(--signal-watch)'
                            : d.doc_type === 'checklist'
                              ? 'var(--signal-buy)'
                              : 'var(--text-tertiary)',
                      }}
                    >
                      {d.doc_type}
                    </span>
                  </td>
                  <td className="py-1" style={{ color: 'var(--text-primary)' }}>
                    {d.launch_title ?? '—'}
                  </td>
                  <td className="py-1">
                    {d.product_name ?? (
                      <span style={{ color: 'var(--text-tertiary)' }}>
                        not in our catalog
                      </span>
                    )}
                  </td>
                  <td className="py-1">
                    <a
                      href={d.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 hover:underline"
                    >
                      open <ExternalLink className="w-3 h-3" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px]" style={{ color: 'var(--text-tertiary)' }}>
            Rows reading <em>not in our catalog</em> are onboarding material — Topps has published
            the odds and checklist for a product we don&apos;t carry. Note EQL only lists products
            Topps ran a drop for, so a product missing here does not mean Topps published nothing.
          </p>
        </div>
      </div>
    </details>
  );
}
