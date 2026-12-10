import { supabaseAdmin } from '@/lib/supabase';
import { isFeatureFlagEnabled } from '@/lib/feature-flags';

// Private-beta switch — toggle via SQL (feature_flags.private_beta_unlimited),
// no deploy. While ON, every user gets unlimited analyses / slab lookups /
// break logging (gates on /api/analysis, /api/card-lookup, /api/my-breaks all
// flow through checkUsage). Rationale (Brody, 2026-06): with this
// few users we need DATA more than revenue. Not forever — flip off when ready.
// The actual usage DATA (break records, analysis runs, PostHog events) is
// captured independently, so bypassing the counter loses no signal.
export const PRIVATE_BETA_UNLIMITED_FLAG = 'private_beta_unlimited';

export interface UsageResult {
  allowed: boolean;
  remaining: number | null; // null = unlimited
  plan: string;
  upgrade?: boolean;
  /**
   * What `consumeUsage` needs to charge this user, carried from the check so
   * it does not have to re-read the profile. Absent when nothing is metered
   * (beta, admin, or a refusal) — `consumeUsage` then does nothing.
   */
  charge?: { userId: string; used: number };
}

// Free-tier lifetime allowance. Bumped 3 → 5 on 2026-05-20 for private beta
// breathing room. Exported so consumer-facing copy in /subscribe (and any
// future "X analyses left" UI) stays in lockstep with the gate.
export const FREE_TIER_ANALYSIS_LIMIT = 5;

const LIMITS: Record<string, number> = {
  free: FREE_TIER_ANALYSIS_LIMIT, // lifetime (not monthly)
  hobby: 10,                      // per billing period
  // pro: unlimited
};

/**
 * Whether this user may run one metered action — WITHOUT charging for it.
 *
 * Split from the charge on 2026-12-05. It used to be one call made at the top
 * of each route, before the payload was even validated, so a request that was
 * about to be refused still cost the caller an analysis: on /api/analysis that
 * was six early 400s (legacy shape, missing productId, no team or player,
 * missing askPrice, zero cases, an unpriceable mix) plus anything
 * runBreakAnalysis threw, and on /api/card-lookup every validation branch.
 * /api/my-breaks already validated first, so only its failures charged.
 *
 * The order that works: `checkUsage` up front, so a user over their limit
 * still gets a 403 before any work happens, then `consumeUsage` once the
 * response is a real one. Pass it `result.charge`.
 */
export async function checkUsage(userId: string): Promise<UsageResult> {
  // Private-beta unlimited: short-circuit before any plan/limit logic. Flip
  // off via the feature flag to restore paid tiers.
  if (await isFeatureFlagEnabled(PRIVATE_BETA_UNLIMITED_FLAG)) {
    return { allowed: true, remaining: null, plan: 'beta' };
  }

  // Admin/contributor users always have unlimited access
  const { data: roles } = await supabaseAdmin
    .from('user_roles')
    .select('role')
    .eq('user_id', userId);
  if (roles && roles.length > 0) {
    return { allowed: true, remaining: null, plan: 'admin' };
  }

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('subscription_plan, subscription_status, analyses_used, analyses_reset_at, current_period_end')
    .eq('id', userId)
    .single();

  if (!profile) return { allowed: false, remaining: 0, plan: 'free', upgrade: true };

  const plan = profile.subscription_plan ?? 'free';
  const status = profile.subscription_status ?? 'active';

  // Canceled or past_due — treat as free
  const effectivePlan = (status === 'active' || status === 'trialing') ? plan : 'free';

  // Pro = unlimited, but still counted (the number drives admin reporting).
  if (effectivePlan === 'pro') {
    return {
      allowed: true,
      remaining: null,
      plan: 'pro',
      charge: { userId, used: profile.analyses_used ?? 0 },
    };
  }

  // Hobby — check if we need to reset the counter (new billing period)
  if (effectivePlan === 'hobby' && profile.current_period_end) {
    const resetAt = new Date(profile.analyses_reset_at ?? 0);
    const periodEnd = new Date(profile.current_period_end);
    // If reset_at is before period_end minus ~30 days, the counter is from a previous period
    // Simpler: if reset_at is more than 30 days old, reset
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    if (resetAt < thirtyDaysAgo) {
      await supabaseAdmin
        .from('profiles')
        .update({ analyses_used: 0, analyses_reset_at: new Date().toISOString() })
        .eq('id', userId);
      profile.analyses_used = 0;
    }
  }

  const limit = LIMITS[effectivePlan] ?? FREE_TIER_ANALYSIS_LIMIT;
  const used = profile.analyses_used ?? 0;

  if (used >= limit) {
    return {
      allowed: false,
      remaining: 0,
      plan: effectivePlan,
      upgrade: true,
    };
  }

  return {
    allowed: true,
    remaining: limit - used - 1,
    plan: effectivePlan,
    charge: { userId, used },
  };
}

/**
 * Charge one metered action. Call it only once the caller is returning a real
 * result — never before validation, and never on a path that errors.
 *
 * No-op when `charge` is undefined, which covers every unmetered case
 * (private-beta unlimited, admin/contributor, and any refusal).
 *
 * `used` rides along from `checkUsage` rather than being re-read, so this
 * costs one write and no extra read — the same two queries the combined call
 * made. The read-then-write is not atomic, which it never was; two requests
 * racing inside one user's session can still lose a count. That is unchanged
 * here and would need a Postgres-side increment to fix.
 */
export async function consumeUsage(usage: UsageResult): Promise<void> {
  if (!usage.charge) return;
  await supabaseAdmin
    .from('profiles')
    .update({ analyses_used: usage.charge.used + 1 })
    .eq('id', usage.charge.userId);
}
