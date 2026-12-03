# Topps odds & checklists (launches.topps.com)

Topps publishes an odds sheet and a checklist for most of its releases. We used
to hand-import both. This ingests them automatically and flags when Topps
republishes a checklist for a product we already carry.

Shipped 2026-12-03. Admin-only; **nothing here touches the pricing engine.**

## Why the CDN is not the thing to watch

The PDFs live on `cdn.shopify.com`, which is not listable, and the filenames
cannot be constructed:

```
2024ToppsChromeFormula1Odds.pdf
2025-26_Topps_Chrome_Updates_Basketball_odds.pdf      lowercase "odds"
2024ToppsChromeSapphireFootballOdds_1.pdf             "_1"
2024StarWarsMasterworkOdds_0f7d64ee-…-473e2c.pdf      UUID
2026-09-28_2026-Topps-Cosmic-Chrome-Baseball_Odds.pdf date-prefixed
```

Hyphens, underscores, nothing, random casing, optional date prefixes, `_FINAL`,
`_11`, UUIDs. Any URL-construction scheme is a fantasy. The links have to be
discovered.

## The source

`launches.topps.com` is an EQL storefront on **Gatsby 4.25.9**, `robots.txt` is
`Allow: /`, and Gatsby publishes each page's data as static JSON:

```
https://launches.topps.com/page-data/en-US/launch/page-data.json
```

One ~2 MB GET returns **319 launches back to 2023 and 152 PDFs** — no Firecrawl,
no JS rendering, no LLM, no API key. Cleaner than any other ingest we have.

Measured 2026-12-03: **64 odds, 86 checklists, 2 education sheets.**

## Three measurements that drive the design

### 1. Classify by LINK TEXT, never by filename

Observed labels: `Download checklist` (59), `Download odds` (29), `Checklist`
(16), `Odds` (14), `View Checklist` (4), `Download Odds` (1).

Filenames lie, three different ways:

| File | Reality |
|---|---|
| `Cheklist_chrome_black.pdf` | typo — it is a checklist |
| `Premier_League_Royalty_Odd_Sheet.pdf` | "Odd Sheet" — it is odds |
| `cdn.sanity.io/.../027e8f71….pdf` | content hash — no information at all |

The last class is decisive: **no filename rule can ever classify those.** The
label can, and does.

### 2. `?v=` is the publish timestamp

Shopify writes the asset-updated epoch there. Verified against the filenames
that carry their own date: `v=1790610132` → `2026-09-28`, matching
`2026-09-28_..._Odds.pdf`.

That makes staleness answerable from **the source's clock** rather than from
when we happened to look — no everything-is-new stampede on first ingest, and a
republish at the same URL bumps `v` by itself.

### 3. A label must be a caption, not a sentence

When a URL sits alone on its own line, the preceding line is often body copy
(`"…collectible as the Merc with a Mouth himself."`,
`"All sales are final. Art subject to change…"`). Trusting that meant a
sentence containing the word "odds" could mislabel a checklist. Labels are
therefore capped at 40 characters and rejected if they carry sentence
punctuation — every real label observed is under 20. A rejected label yields
null and classification falls back to the filename, which is weaker but honest.

## Staleness flag

`topps_stale_checklists()` returns products whose variant set predates the
newest checklist Topps published, comparing `published_at` against
`max(player_product_variants.created_at)`.

**It is a prompt to check, not proof of a defect.** Topps republishes for
corrections, additions and formatting alike and says which nowhere. The proxy
is also deliberately CONSERVATIVE — a re-hydrate or re-match bumps
`created_at` without a new checklist, so it under-reports rather than
over-reports. For a flag whose only action is "a human goes and looks",
quiet-when-unsure is the right bias.

Checklist revisions are visible in the filenames, which is the signal:

```
2025_Chrome_Football_Checklist.pdf
2025_Chrome_Football_Checklist_040826.pdf     ← revision
```

## Known limits — read before trusting this

- **EQL only lists products Topps ran a drop for.** The `2026 Topps Cosmic
  Chrome Baseball` odds sheet that prompted this work is **not** in the index.
  A product missing here does NOT mean Topps published nothing.
- **Only `cdn.shopify.com` carries `?v=`.** Docs on `www.topps.com`,
  `cdn.sanity.io` and `assets.contentstack.io` have no publish date and are
  invisible to the staleness check. The panel prints that count rather than
  hiding it.
- **HTTP `Last-Modified` was evaluated as a fallback and rejected.**
  contentstack returned *today's* date for a checklist published weeks earlier
  (a CDN cache fill, not a publish time), and `www.topps.com` 403s a HEAD.
  A wrong publish date manufactures the exact false alarm this must not raise.
- **Matching is strict on purpose.** It reuses `matchBreakTitle`, tuned to miss
  rather than over-claim. A false positive would claim a product's checklist is
  stale on the strength of a different product's release.
- **Odds are NOT auto-applied.** `hobbyEVPerBox = Σ(variantEV × 1/hobby_odds)`
  is the money path, and the Austin Reaves blowup came out of it. Discovered
  odds are a link for a human to run through the existing `parse-odds` route.

## Where it runs

- Ingest: a leg on the 09:00 UTC `/api/cron/refresh-break-feed`, in its own
  try/catch so a Topps outage cannot make a healthy feed pull look like a
  failed cron.
- Surface: **Topps odds & checklists** panel on `/admin/data-health`, beside
  the CardHedger additions feed — the same loop, a different source.
- Tests: `npx tsx scripts/verify-topps-launch-parse.ts`.

## Files

| File | Role |
|---|---|
| [lib/topps-launch-parse.ts](../lib/topps-launch-parse.ts) | fetch + classify. Imports no DB client, so it stays testable without env |
| [lib/topps-launches.ts](../lib/topps-launches.ts) | match, upsert, staleness reads |
| `topps_launch_docs` | one row per PDF, keyed on the URL without its query |
| `topps_stale_checklists()` | the flag |
