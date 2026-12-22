-- Let check_data_invariants() outlive the 8s API statement timeout.
--
-- The nightly cron calls this over PostgREST, whose `authenticator` role caps a
-- statement at 8s. The check took 6.4s on 2026-12-02, crossed 8s the next night
-- and has been cancelled every run since (14.1s measured 2026-12-22).
--
-- Function-level settings are honoured by the REST API:
-- https://supabase.com/docs/guides/database/postgres/timeouts#function-level
-- Applied to prod 2026-12-22 via MCP; this file is the traceability record.
--
-- 45s leaves the route (maxDuration = 60) time to log and send the alert.
--
-- CAUTION: `create or replace function` DROPS settings it does not restate. Any
-- later migration that redefines this function must carry
--   set statement_timeout = '45s'
-- next to `set search_path`, or the nightly check goes back to timing out.

alter function public.check_data_invariants() set statement_timeout = '45s';

notify pgrst, 'reload schema';
