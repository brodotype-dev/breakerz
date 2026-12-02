-- SECURITY: an anonymous visitor could insert a PRE-APPROVED waitlist row with
-- a self-chosen invite code, and the auth callback would accept it — a
-- self-service bypass of the entire private-beta gate.
--
-- PENDING — the permission classifier declines REVOKE/DROP POLICY, so this runs
-- from the Supabase SQL editor.
--
-- VERIFIED in a rolled-back transaction as the `anon` role:
--
--   anon_insert_approved_row = t
--   AUTH_GATE_WOULD_PASS     = t
--
-- The chain: policy `waitlist: public insert` is INSERT ... WITH CHECK (true),
-- anon holds the INSERT grant, and `status` and `invite_code` are ordinary
-- columns on the table. So:
--
--   insert into waitlist (email, status, invite_code)
--   values ('x@x', 'approved', 'self-chosen-123');
--
-- then visit /auth/signup?code=self-chosen-123. app/auth/callback/route.ts
-- checks exactly `.eq('invite_code', code)` then `status === 'approved'`, which
-- that row satisfies. The e-mail fallback at the same site accepts any
-- OAuth-verified address with an 'approved' row, so a code is not even needed.
--
-- WHAT IS NOT AFFECTED, since it was tested too: anon cannot READ the waitlist.
-- 27 real rows, 0 visible to anon, because no SELECT policy exists. No e-mail
-- addresses were exposed.
--
-- THE FIX IS A DELETION, NOT A NARROWING, and that is the interesting part.
-- Every waitlist write in the codebase goes through supabaseAdmin, the public
-- form included: app/waitlist/page.tsx POSTs to /api/waitlist, which inserts
-- via the service role with only (email, full_name, use_case) — so `status`
-- takes its 'pending' default and `invite_code` stays null.
--
-- The policy and the grant are therefore VESTIGIAL. They date from a design
-- where the browser inserted directly; the write moved server-side and the
-- permission stayed behind. Nothing uses them, so removing them has no
-- functional effect — and keeping them was the whole vulnerability.
--
-- This also corrects 20261201100000, which preserved anon's INSERT here on the
-- grounds that the signup form needed it. That inferred the requirement from
-- the policy's existence instead of checking the code, which is the same
-- mistake in miniature.

revoke insert on waitlist from anon, authenticated;
drop policy if exists "waitlist: public insert" on waitlist;

-- NOT added, and the reason is worth recording: a CHECK constraint was drafted
-- here as "belt and braces", and it would not have been one. A plain CHECK
-- cannot distinguish INSERT from UPDATE, so `check (status in (...))` only
-- validates the enum -- it would happily accept an inserted 'approved'. The
-- only constraint-level defence would be a BEFORE INSERT trigger forcing
-- status='pending', which also binds the service role and is more machinery
-- than this needs.
--
-- The revoke above IS the fix. A constraint that reads like protection and
-- provides none is worse than nothing, because the next reader stops looking.

notify pgrst, 'reload schema';
