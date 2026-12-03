-- Odds + checklist PDFs Topps publishes on launches.topps.com.
--
-- Applied to prod 2026-12-03 via MCP; this file is the traceability record.
-- See docs/topps-launches.md for why the CDN is not watchable and why the
-- link text, not the filename, decides doc_type.

create table if not exists topps_launch_docs (
  url_key       text primary key,
  url           text not null,
  doc_type      text not null check (doc_type in ('odds','checklist','other')),
  label         text,
  launch_slug   text,
  launch_title  text,
  launch_start  date,
  published_at  timestamptz,
  version       text,
  matched_product_id uuid references products(id) on delete set null,
  match_reason  text,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);

comment on table topps_launch_docs is
  'Odds + checklist PDFs Topps publishes on launches.topps.com (EQL/Gatsby page-data JSON). Source of truth for "Topps republished a checklist for a product we carry". Admin-only.';
comment on column topps_launch_docs.published_at is
  'Decoded from the Shopify asset ?v= timestamp, NOT from when we first saw it. Authoritative publish date, so staleness needs no bootstrap window and a republish bumps it on its own. NULL on the three hosts that carry no version (www.topps.com, cdn.sanity.io, assets.contentstack.io) -- Last-Modified was rejected as a fallback, see the doc.';
comment on column topps_launch_docs.doc_type is
  'Classified from the page link text ("Download odds"/"Download checklist"), never the filename: Cheklist_chrome_black.pdf is typo''d, Premier_League_Royalty_Odd_Sheet.pdf says "Odd Sheet", and the Sanity docs are content hashes with no name at all.';

create index if not exists topps_launch_docs_product_idx
  on topps_launch_docs (matched_product_id, doc_type, published_at desc);
create index if not exists topps_launch_docs_published_idx
  on topps_launch_docs (published_at desc);

-- Gotcha #12: admin-only / internal. Only supabaseAdmin touches this.
alter table topps_launch_docs enable row level security;
revoke all on topps_launch_docs from anon, authenticated;

notify pgrst, 'reload schema';
