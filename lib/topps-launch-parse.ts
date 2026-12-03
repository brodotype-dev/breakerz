// Topps' own odds + checklist PDFs, discovered rather than guessed.
//
// ## Why not watch the CDN
//
// The PDFs sit on cdn.shopify.com, which is not listable, and the filenames
// cannot be constructed. Real examples from one folder:
//
//   2024ToppsChromeFormula1Odds.pdf
//   2025-26_Topps_Chrome_Updates_Basketball_odds.pdf      lowercase "odds"
//   2024ToppsChromeSapphireFootballOdds_1.pdf             "_1"
//   2024StarWarsMasterworkOdds_0f7d64ee-...-473e2c.pdf    UUID
//   2026-09-28_2026-Topps-Cosmic-Chrome-Baseball_Odds.pdf date-prefixed
//
// Hyphens, underscores, nothing, random casing, optional date prefixes,
// _FINAL, _11, UUIDs. Any URL-construction scheme is a fantasy.
//
// ## What is watchable
//
// launches.topps.com is an EQL storefront built on Gatsby (robots.txt is
// `Allow: /`), and Gatsby publishes each page's data as static JSON. One GET
// of ~2MB returns every launch with its linked PDFs — no Firecrawl, no JS
// rendering, no LLM, no API key.
//
// ## Two things measured 2026-12-02 that drive the design
//
// 1. CLASSIFY BY LINK TEXT, NEVER BY FILENAME. The page labels each link
//    "Download odds" / "Download checklist" (case varies). Filenames lie:
//    `Cheklist_chrome_black.pdf` is a typo'd checklist,
//    `Premier_League_Royalty_Odd_Sheet.pdf` says "Odd Sheet" and lives in a
//    DIFFERENT Topps Shopify store, and 6 docs are Sanity content hashes
//    (`hj34sz77/production/<sha>.pdf`) carrying no information whatsoever.
//
// 2. `?v=` IS THE PUBLISH TIMESTAMP (Unix seconds). Verified against the
//    filenames that carry a date: v=1790610132 -> 2026-09-28, matching
//    `2026-09-28_..._Odds.pdf`. That makes staleness answerable from the
//    SOURCE's clock rather than from when we happened to look — no
//    everything-is-new stampede on the first ingest, and a republish at the
//    same URL bumps `v` on its own.
//
// ## Honest limits
//
// EQL only lists products Topps ran a drop for. The 2026 Topps Cosmic Chrome
// Baseball odds sheet that prompted this work is NOT in the index. This is a
// good source, not a complete one — treat a miss as "not here", never as
// "Topps published nothing".

// NO imports of lib/supabase here, deliberately. That module builds its
// client at module scope, so importing it would make every pure function in
// this file untestable without env -- the same trap that put
// playerNamesAgree in its own leaf module.

const LAUNCH_INDEX_URL =
  'https://launches.topps.com/page-data/en-US/launch/page-data.json';

export type ToppsDocType = 'odds' | 'checklist' | 'other';

export interface ToppsDoc {
  urlKey: string;
  url: string;
  docType: ToppsDocType;
  label: string | null;
  launchSlug: string | null;
  launchTitle: string | null;
  launchStart: string | null;
  publishedAt: string | null;
  version: string | null;
}

export interface ToppsIngestSummary {
  draws: number;
  docsFound: number;
  odds: number;
  checklists: number;
  other: number;
  matchedToProducts: number;
  inserted: number;
  updated: number;
  durationMs: number;
}

/** Strip the query so a republish at the same path updates one row instead of
 *  minting a second. The version lives in its own column. */
export function toppsUrlKey(url: string): string {
  return url.split('?')[0];
}

/** `?v=1790610132` -> ISO timestamp. Shopify writes asset-updated epoch
 *  seconds here; anything out of a sane range is treated as absent rather
 *  than coerced, since a bogus date would drive a false staleness flag. */
export function publishedAtFromUrl(url: string): { version: string | null; publishedAt: string | null } {
  const m = /[?&]v=(\d{9,11})\b/.exec(url);
  if (!m) return { version: null, publishedAt: null };
  const secs = Number(m[1]);
  // 2015-01-01 .. 2050-01-01
  if (!Number.isFinite(secs) || secs < 1_420_070_400 || secs > 2_524_608_000) {
    return { version: m[1], publishedAt: null };
  }
  return { version: m[1], publishedAt: new Date(secs * 1000).toISOString() };
}

/**
 * Classify from the anchor's own text. `labelHint` is the visible link text
 * (or the text immediately preceding the link); the filename is used ONLY as
 * a last resort, and `other` is an honest answer.
 */
export function classifyDoc(labelHint: string | null, url: string): ToppsDocType {
  const hint = (labelHint ?? '').toLowerCase();
  if (/\bodds?\b/.test(hint)) return 'odds';
  if (/check\s?list|cheklist/.test(hint)) return 'checklist';

  // Fallback only. Deliberately tolerant of the observed misspellings.
  const f = url.toLowerCase();
  if (/odds|odd[_-]?sheet/.test(f)) return 'odds';
  if (/check?list|cheklist/.test(f)) return 'checklist';
  return 'other';
}

/** Decode the few HTML entities Topps' rich text actually emits. */
function decode(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/**
 * Pull every PDF link out of a launch's description, with the label that
 * introduces it.
 *
 * The field is PLAIN TEXT, not HTML — measured 2026-12-02, 0 of 319 launches
 * contain an `<a` tag while 182 contain a `.pdf`. Topps writes a bare URL on
 * its own line behind a label:
 *
 *     Download checklist: https://cdn.shopify.com/.../..._Checklist.pdf
 *     Odds: https://www.topps.com/media/pdf/odds/...Odds.pdf
 *
 * Observed labels, in frequency order: "Download checklist" (59), "Download
 * odds" (29), "Checklist" (16), "Odds" (14), "View Checklist" (4), "Download
 * Odds" (1). The label therefore comes from the text preceding the URL on the
 * same line, falling back to the line before it when a label sits on its own
 * line. An `<a href>` branch is kept because the rendered page does use
 * anchors, and a future switch to rich text must not silently return nothing
 * — which is exactly what the first version of this function did.
 *
 * PDFs come from four hosts, not one: cdn.shopify.com (234), www.topps.com
 * (61), cdn.sanity.io (12), assets.contentstack.io (2). Host is never used to
 * decide anything.
 */
export function extractDocsFromHtml(text: string): Array<{ url: string; label: string | null }> {
  const out: Array<{ url: string; label: string | null }> = [];
  if (!text) return out;

  const seen = new Set<string>();
  const push = (rawUrl: string, label: string | null) => {
    // Trailing punctuation from prose ("…Odds.pdf.") is not part of the URL.
    const url = decode(rawUrl).replace(/[),.;'"\]]+$/, '');
    if (!/\.pdf(\?|$)/i.test(url) || seen.has(url)) return;
    seen.add(url);
    out.push({ url, label: label?.replace(/\s+/g, ' ').trim().slice(0, 200) || null });
  };

  // 1. Anchors, if the field ever becomes HTML.
  const anchorRe = /<a\b[^>]*href=["']([^"']+\.pdf[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(text)) !== null) {
    const anchorText = decode(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const usable = anchorText && !/^https?:\/\//i.test(anchorText) && anchorText.length < 80;
    let label: string | null = usable ? anchorText : null;
    if (!label) {
      const before = decode(text.slice(Math.max(0, m.index - 160), m.index).replace(/<[^>]+>/g, ' '));
      label = before.replace(/\s+/g, ' ').trim().slice(-120) || null;
    }
    push(m[1], label);
  }

  // 2. Bare URLs — the real shape today.
  const urlRe = /https?:\/\/[^\s"'<>\\]+\.pdf(?:\?[^\s"'<>\\]*)?/gi;
  while ((m = urlRe.exec(text)) !== null) {
    const before = text.slice(Math.max(0, m.index - 200), m.index);
    const lines = before.split('\n');

    // A label is a SHORT caption ("Download checklist:", "Odds:"), never a
    // sentence. Two real failures this rejects:
    //
    //   - Two URLs on one line: the text before the second one IS the first
    //     URL, and a filename like `25-26_Bowman_Basketball_Odds.pdf` would
    //     then classify an Education Sheet as odds.
    //   - A URL alone on its own line: the preceding line is body copy, e.g.
    //     "…collectible as the Merc with a Mouth himself." or "All sales are
    //     final. Art subject to change…". Prose that happened to contain the
    //     word "odds" would mislabel a checklist, so length is the guard —
    //     every observed real label is under 20 characters.
    //
    // A rejected label yields null, and classifyDoc falls back to the
    // filename, which is a weaker signal but an honest one.
    const MAX_LABEL = 40;
    const isLabel = (s: string) =>
      !!s &&
      s.length <= MAX_LABEL &&
      !/https?:\/\//i.test(s) &&
      !/\.pdf\b/i.test(s) &&
      // A caption is at most a few words and carries no sentence punctuation.
      !/[.!?]\s/.test(s);

    const clean = (s: string) => s.trim().replace(/[:\-–]\s*$/, '').trim();

    const sameLine = clean(lines[lines.length - 1] ?? '');
    let label: string | null = isLabel(sameLine) ? sameLine : null;
    if (!label) {
      // Label on its own line above the bare URL.
      const prior = lines.slice(0, -1).map(l => l.trim()).filter(Boolean);
      for (let i = prior.length - 1; i >= 0 && i >= prior.length - 2; i--) {
        const cand = clean(prior[i]);
        if (isLabel(cand)) { label = cand; break; }
      }
    }
    push(m[0], label);
  }

  return out;
}

interface Draw {
  slug?: string | null;
  name?: string | null;
  start?: string | null;
  description?: string | null;
  extraDescription?: string | null;
}

/** Launch slugs are per-SKU ("…-hobby-box", "…-hobby-box-sealed-case"), which
 *  is packaging, not product. Trimmed so both SKUs of one release resolve to
 *  the same product instead of looking like two gaps. */
export function titleFromSlug(slug: string): string {
  return slug
    .replace(
      /-(hobby|retail|value|blaster|mega|jumbo|collector|collectors|happy-little)?-?(box|case|pack|tin)(-sealed-case|-sealed|-pre-order)?(-\d+)?$/,
      ''
    )
    .replace(/-(sealed-case|pre-order)$/, '')
    .replace(/-\d+$/, '')
    .split('-')
    .map(w => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

export async function fetchToppsLaunchDocs(): Promise<{ draws: number; docs: ToppsDoc[] }> {
  const res = await fetch(LAUNCH_INDEX_URL, {
    signal: AbortSignal.timeout(60_000),
    headers: { accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`launches.topps.com returned HTTP ${res.status}`);
  const json = (await res.json()) as { result?: { pageContext?: { draws?: Draw[] } } };
  const draws = json.result?.pageContext?.draws ?? [];

  // Keyed so the same PDF linked from both the box and sealed-case launches
  // collapses to one row. First writer wins, which is the earlier launch.
  const byKey = new Map<string, ToppsDoc>();

  for (const d of draws) {
    const html = `${d.description ?? ''}\n${d.extraDescription ?? ''}`;
    const slug = d.slug ?? null;
    const title = slug ? titleFromSlug(slug) : (d.name ?? null);
    for (const { url, label } of extractDocsFromHtml(html)) {
      const urlKey = toppsUrlKey(url);
      if (byKey.has(urlKey)) continue;
      const { version, publishedAt } = publishedAtFromUrl(url);
      byKey.set(urlKey, {
        urlKey,
        url,
        docType: classifyDoc(label, url),
        label: label?.slice(0, 200) ?? null,
        launchSlug: slug,
        launchTitle: title,
        launchStart: d.start ? d.start.slice(0, 10) : null,
        publishedAt,
        version,
      });
    }
  }

  return { draws: draws.length, docs: [...byKey.values()] };
}
