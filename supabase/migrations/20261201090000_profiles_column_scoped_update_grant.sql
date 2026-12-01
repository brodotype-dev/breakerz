-- SECURITY (HIGH): any logged-in user could grant themselves a Pro
-- subscription and reset their usage counter.
--
-- PENDING — the Claude Code permission classifier declined the REVOKE
-- statements as destructive, so this runs from the Supabase SQL editor.
--
-- VERIFIED, not inferred. Impersonating a real user as the `authenticated`
-- role inside a rolled-back transaction:
--
--   plan_before=free  plan_after=pro  ESCALATION_POSSIBLE=t
--
-- Two correct-looking things combined into a hole:
--   * policy `profiles: self update` — UPDATE ... USING (auth.uid() = id).
--     The intent is right: let a user edit their own profile.
--   * the grant — UPDATE on ALL 29 columns to anon and authenticated, which is
--     Supabase's default for a new table and was never narrowed.
--
-- RLS decides WHICH ROWS; grants decide WHICH COLUMNS. The policy was doing its
-- job perfectly and still permitted this, because nothing restricted the row's
-- billing columns. The anon key ships in the browser bundle, so it was
-- reachable from any user's devtools with a single `.update()`:
--
--   await supabase.from('profiles')
--     .update({ subscription_plan: 'pro', analyses_used: 0 })
--     .eq('id', myUserId)
--
-- FIX: column-scoped UPDATE. The only two user-session writers are
-- app/api/profile/route.ts (6 columns) and app/api/onboarding/route.ts (the
-- onboarding set plus four legal-acceptance fields). Their union is the 18
-- granted below. Everything withheld — stripe_*, subscription_*, analyses_*,
-- current_period_end, id, created_at, full_name, avatar_url — is written only
-- by service-role code (app/api/webhooks/stripe/route.ts, lib/usage.ts,
-- app/auth/callback/route.ts), which bypasses RLS and is unaffected.
--
-- anon loses its grants entirely. They were already inert, since the policy
-- requires auth.uid() = id and auth.uid() is null for anon — so this removes a
-- privilege that would only have mattered if a future policy widened by
-- accident. Which is exactly how this bug happened.

revoke insert, update, delete, truncate, references, trigger
  on profiles from anon, authenticated;
revoke select on profiles from anon;

-- Read stays: the `profiles: self read` policy already scopes it to auth.uid().
grant select on profiles to authenticated;

-- Write, column by column. Adding a profile field that users edit means adding
-- it here too. Adding one to this list that the Stripe webhook or lib/usage.ts
-- owns re-opens the hole.
grant update (
  first_name,
  last_name,
  is_over_18,
  favorite_sports,
  chasing_teams,
  chasing_players,
  experience_level,
  collecting_eras,
  monthly_spend,
  primary_platform,
  referral_source,
  best_pull,
  onboarding_completed_at,
  runs_breaks,
  terms_accepted_at,
  terms_version,
  privacy_accepted_at,
  privacy_version
) on profiles to authenticated;

notify pgrst, 'reload schema';
