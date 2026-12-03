// DB side of the Topps launch ingest: match to our catalog, upsert, and
// answer "is our checklist behind theirs".
//
// All parsing and fetching lives in lib/topps-launch-parse.ts, which imports
// nothing from lib/supabase so it stays testable without env.

import { supabaseAdmin } from './supabase';
import { matchBreakTitle, type MatchableProduct } from './break-feed-match';
import { fetchToppsLaunchDocs, type ToppsIngestSummary } from './topps-launch-parse';

export * from './topps-launch-parse';

/**
 * Fetch, classify, match to our catalog, and upsert.
 *
 * Matching reuses `matchBreakTitle` — the same deliberately strict matcher the
 * break feed uses, tuned to miss rather than over-claim. A false positive here
 * would tell us a product's checklist is stale on the strength of a different
 * product's release, which is worse than silence.
 */
export async function refreshToppsLaunchDocs(): Promise<ToppsIngestSummary> {
  const started = Date.now();
  const { draws, docs } = await fetchToppsLaunchDocs();

  const { data: productRows } = await supabaseAdmin
    .from('products')
    .select('id, name, slug');
  const products: MatchableProduct[] = productRows ?? [];

  const { data: existingRows } = await supabaseAdmin
    .from('topps_launch_docs')
    .select('url_key');
  const existing = new Set((existingRows ?? []).map(r => r.url_key as string));

  const now = new Date().toISOString();
  const rows = docs.map(d => {
    const match = d.launchTitle
      ? matchBreakTitle(d.launchTitle, products)
      : { productId: null, reason: 'no launch title' };
    return {
      url_key: d.urlKey,
      url: d.url,
      doc_type: d.docType,
      label: d.label,
      launch_slug: d.launchSlug,
      launch_title: d.launchTitle,
      launch_start: d.launchStart,
      published_at: d.publishedAt,
      version: d.version,
      matched_product_id: match.productId,
      match_reason: match.reason,
      last_seen_at: now,
    };
  });

  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabaseAdmin
      .from('topps_launch_docs')
      .upsert(rows.slice(i, i + 200), { onConflict: 'url_key' });
    if (error) throw error;
  }

  const inserted = rows.filter(r => !existing.has(r.url_key)).length;
  return {
    draws,
    docsFound: docs.length,
    odds: docs.filter(d => d.docType === 'odds').length,
    checklists: docs.filter(d => d.docType === 'checklist').length,
    other: docs.filter(d => d.docType === 'other').length,
    matchedToProducts: rows.filter(r => r.matched_product_id).length,
    inserted,
    updated: rows.length - inserted,
    durationMs: Date.now() - started,
  };
}

// ── Staleness ────────────────────────────────────────────────────────────────

export interface StaleChecklist {
  productId: string;
  productName: string;
  isActive: boolean;
  docUrl: string;
  docLabel: string | null;
  publishedAt: string;
  /** Newest variant row we hold for the product — our checklist's age. */
  variantsBuiltAt: string | null;
  variantCount: number;
  daysBehind: number;
}

/**
 * Products whose variant set predates the newest checklist Topps published.
 *
 * The comparison is `published_at` (Shopify's asset clock) against
 * `max(player_product_variants.created_at)`. That proxy is CONSERVATIVE: a
 * re-hydrate or re-match bumps `created_at` without a new checklist, so this
 * under-reports rather than over-reports. For a flag that asks a human to go
 * look, quiet-when-unsure is the right bias.
 *
 * It is a prompt to check, not proof of a defect — Topps republishes for
 * corrections, additions and formatting alike, and nothing here says which.
 */
export async function findStaleChecklists(): Promise<StaleChecklist[]> {
  const { data, error } = await supabaseAdmin.rpc('topps_stale_checklists');
  if (error) throw error;
  return (data ?? []).map((r: Record<string, unknown>) => ({
    productId: r.product_id as string,
    productName: r.product_name as string,
    isActive: r.is_active as boolean,
    docUrl: r.doc_url as string,
    docLabel: (r.doc_label as string) ?? null,
    publishedAt: r.published_at as string,
    variantsBuiltAt: (r.variants_built_at as string) ?? null,
    variantCount: Number(r.variant_count ?? 0),
    daysBehind: Number(r.days_behind ?? 0),
  }));
}

export interface ToppsDocFeedRow {
  url: string;
  doc_type: string;
  label: string | null;
  launch_title: string | null;
  published_at: string | null;
  matched_product_id: string | null;
  product_name: string | null;
}

/** Recently published docs, newest first. Pure read for the admin panel. */
export async function getRecentToppsDocs(limit = 40): Promise<{
  rows: ToppsDocFeedRow[];
  totals: { docs: number; odds: number; checklists: number; matched: number };
}> {
  const { data } = await supabaseAdmin
    .from('topps_launch_docs')
    .select('url, doc_type, label, launch_title, published_at, matched_product_id, products(name)')
    // published_at is null for the topps.com/media/pdf host (no ?v=), so those
    // sort last rather than being dropped -- they are still real documents.
    .order('published_at', { ascending: false, nullsFirst: false })
    .limit(limit);

  const rows: ToppsDocFeedRow[] = ((data ?? []) as unknown as Array<
    Record<string, unknown> & { products: { name: string } | null }
  >).map(r => ({
    url: r.url as string,
    doc_type: r.doc_type as string,
    label: (r.label as string) ?? null,
    launch_title: (r.launch_title as string) ?? null,
    published_at: (r.published_at as string) ?? null,
    matched_product_id: (r.matched_product_id as string) ?? null,
    product_name: r.products?.name ?? null,
  }));

  const counts = async (filter?: Record<string, string>) => {
    let q = supabaseAdmin.from('topps_launch_docs').select('url', { count: 'exact', head: true });
    if (filter?.doc_type) q = q.eq('doc_type', filter.doc_type);
    if (filter?.matched) q = q.not('matched_product_id', 'is', null);
    const { count } = await q;
    return count ?? 0;
  };
  const [docs, odds, checklists, matched] = await Promise.all([
    counts(),
    counts({ doc_type: 'odds' }),
    counts({ doc_type: 'checklist' }),
    counts({ matched: 'y' }),
  ]);

  return { rows, totals: { docs, odds, checklists, matched } };
}

/**
 * Matched checklists we CANNOT staleness-check, because their host publishes
 * no timestamp.
 *
 * `?v=` only exists on cdn.shopify.com. Of the four hosts Topps links from,
 * www.topps.com, cdn.sanity.io and assets.contentstack.io carry no version in
 * the URL. HTTP `Last-Modified` was evaluated as a fallback and REJECTED:
 * contentstack returned today's date for a checklist published weeks earlier
 * (a CDN cache fill, not a publish time), and a wrong publish date manufactures
 * exactly the false "your checklist is stale" alarm this feature exists to
 * avoid. www.topps.com 403s a HEAD outright.
 *
 * So these are reported as unknown rather than guessed at. Surfacing the count
 * is the point: a silent omission would make the staleness panel look more
 * complete than it is.
 */
export async function countUncheckableChecklists(): Promise<number> {
  const { count } = await supabaseAdmin
    .from('topps_launch_docs')
    .select('url_key', { count: 'exact', head: true })
    .eq('doc_type', 'checklist')
    .not('matched_product_id', 'is', null)
    .is('published_at', null);
  return count ?? 0;
}
