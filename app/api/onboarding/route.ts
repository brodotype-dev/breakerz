import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase';
import type { ExperienceLevel, MonthlySpend, Platform, ReferralSource } from '@/lib/types';
import { TERMS_VERSION, PRIVACY_VERSION } from '@/lib/legal';

const VALID_EXPERIENCE: ExperienceLevel[] = ['beginner', 'casual', 'regular', 'serious'];
const VALID_SPEND: MonthlySpend[] = ['under_150', '150_500', '500_1000', '1000_5000', '5000_plus'];
const VALID_PLATFORM: Platform[] = ['fanatics_live', 'whatnot', 'ebay', 'dave_adams', 'layton_sports', 'local_card_shop', 'other'];
const VALID_REFERRAL: ReferralSource[] = ['word_of_mouth', 'youtube', 'social_media', 'google', 'reddit', 'referral', 'other'];
const VALID_ERAS = ['modern', '2010s', '2000s', '90s', '80s_earlier'];
const isDev = process.env.NODE_ENV === 'development';

export async function PUT(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  let userId: string;
  if (user) {
    userId = user.id;
  } else if (isDev) {
    const { data } = await supabaseAdmin.from('profiles').select('id').limit(1).single();
    if (!data) return NextResponse.json({ error: 'No profiles in dev DB' }, { status: 500 });
    userId = data.id;
  } else {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const {
      is_over_18,
      experience_level,
      favorite_sports,
      collecting_eras,
      primary_platform,
      monthly_spend,
      runs_breaks,
      referral_source,
      best_pull,
      accept_terms,
      accept_privacy,
    } = body;

    if (typeof is_over_18 !== 'boolean') {
      return NextResponse.json({ error: 'is_over_18 required' }, { status: 400 });
    }
    // The 18+ gate is enforced HERE, not only in the client. Before
    // 2026-08-31 an `is_over_18: false` payload was accepted and STILL marked
    // onboarding complete — the age gate was client-side theater.
    if (is_over_18 === false) {
      return NextResponse.json(
        { error: 'You must be 18 or older to use BreakIQ.' },
        { status: 403 },
      );
    }
    if (!VALID_EXPERIENCE.includes(experience_level)) {
      return NextResponse.json({ error: 'Invalid experience_level' }, { status: 400 });
    }
    if (!VALID_SPEND.includes(monthly_spend)) {
      return NextResponse.json({ error: 'Invalid monthly_spend' }, { status: 400 });
    }
    if (!VALID_PLATFORM.includes(primary_platform)) {
      return NextResponse.json({ error: 'Invalid primary_platform' }, { status: 400 });
    }
    if (!VALID_REFERRAL.includes(referral_source)) {
      return NextResponse.json({ error: 'Invalid referral_source' }, { status: 400 });
    }
    // Accept only a real boolean. `false` ("I buy into breaks") is a valid
    // answer, so a truthy check would silently discard half the responses;
    // anything else (missing, null, a string) is stored as NULL = never asked,
    // which readers must treat as "show the buyer view".
    if (runs_breaks !== undefined && runs_breaks !== null && typeof runs_breaks !== 'boolean') {
      return NextResponse.json({ error: 'Invalid runs_breaks' }, { status: 400 });
    }

    const cleanEras = Array.isArray(collecting_eras)
      ? collecting_eras.filter((e: string) => VALID_ERAS.includes(e))
      : [];

    const cleanSports = Array.isArray(favorite_sports)
      ? favorite_sports.map((s: string) => String(s).trim()).filter(Boolean)
      : [];

    const db = isDev && !user ? supabaseAdmin : supabase;

    // Legal acceptance round-tripped from the wizard. The client only sends
    // accept_* when the profile lacks acceptance — e.g. users admitted via
    // /auth/signin by the email-approval fallback, whose bare /auth/callback
    // carried no accept_* params and so landed with terms_accepted_at = null
    // and no surface to fix it. Same rules as /auth/callback: honor only the
    // CURRENT published versions, and never overwrite an existing timestamp.
    let legalFields: Record<string, string> = {};
    if (accept_terms === TERMS_VERSION && accept_privacy === PRIVACY_VERSION) {
      const { data: cur } = await db
        .from('profiles')
        .select('terms_accepted_at, privacy_accepted_at')
        .eq('id', userId)
        .maybeSingle();
      if (!cur?.terms_accepted_at || !cur?.privacy_accepted_at) {
        const nowIso = new Date().toISOString();
        legalFields = {
          terms_accepted_at: nowIso,
          terms_version: TERMS_VERSION,
          privacy_accepted_at: nowIso,
          privacy_version: PRIVACY_VERSION,
        };
      }
    }

    const { data: updated, error } = await db
      .from('profiles')
      .update({
        ...legalFields,
        is_over_18,
        experience_level,
        favorite_sports: cleanSports,
        collecting_eras: cleanEras,
        primary_platform,
        monthly_spend,
        runs_breaks: typeof runs_breaks === 'boolean' ? runs_breaks : null,
        referral_source,
        best_pull: best_pull ? String(best_pull).trim().slice(0, 500) : null,
        onboarding_completed_at: new Date().toISOString(),
      })
      .eq('id', userId)
      .select('id')
      .maybeSingle();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    // Zero rows matched (no profile row, or RLS filtered it). Previously the
    // bare `.update().eq()` returned `{ ok: true }` here, so the client routed
    // on as if onboarding had completed when nothing was written.
    if (!updated) return NextResponse.json({ error: 'Profile not found' }, { status: 404 });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
