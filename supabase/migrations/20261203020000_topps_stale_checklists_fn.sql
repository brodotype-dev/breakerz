-- "Topps published a checklist newer than our variant set."
--
-- Applied to prod 2026-12-03 via MCP; this file is the traceability record.
--
-- A PROMPT TO CHECK, NOT PROOF OF A DEFECT. Topps republishes for corrections,
-- additions and formatting alike and says which nowhere.

create or replace function topps_stale_checklists()
returns table (
  product_id        uuid,
  product_name      text,
  is_active         boolean,
  doc_url           text,
  doc_label         text,
  published_at      timestamptz,
  variants_built_at timestamptz,
  variant_count     bigint,
  days_behind       integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with built as (
    -- Our checklist's age, proxied by the newest variant row. CONSERVATIVE:
    -- a re-hydrate or re-match bumps created_at without a new checklist, so
    -- this under-reports staleness. Quiet-when-unsure is the right bias for a
    -- flag whose only action is "a human goes and looks".
    select pp.product_id,
           max(v.created_at) as built_at,
           count(v.id)       as variant_count
      from player_products pp
      join player_product_variants v on v.player_product_id = pp.id
     group by pp.product_id
  ),
  newest_doc as (
    select distinct on (d.matched_product_id)
           d.matched_product_id as product_id,
           d.url, d.label, d.published_at
      from topps_launch_docs d
     where d.matched_product_id is not null
       and d.doc_type = 'checklist'
       and d.published_at is not null
     order by d.matched_product_id, d.published_at desc
  )
  select p.id, p.name, p.is_active, n.url, n.label, n.published_at,
         b.built_at, coalesce(b.variant_count, 0),
         greatest(0, extract(day from (n.published_at - b.built_at)))::integer
    from newest_doc n
    join products p on p.id = n.product_id
    join built b    on b.product_id = p.id
   where n.published_at > b.built_at
   order by p.is_active desc, n.published_at desc;
$$;

comment on function topps_stale_checklists is
  'Products whose variant set predates the newest checklist Topps published (launches.topps.com). A prompt to check, not proof of a defect.';

-- Gotcha #12: EXECUTE is granted to PUBLIC by default, which would expose this
-- at POST /rest/v1/rpc/. Only supabaseAdmin calls it.
revoke execute on function topps_stale_checklists() from public, anon, authenticated;

notify pgrst, 'reload schema';
