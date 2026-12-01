import { NextRequest, NextResponse } from 'next/server';
import { checkRole } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase';
import { prepareGap } from '@/lib/break-feed-prepare';

export const dynamic = 'force-dynamic';
// findCanonicalSet hits CardHedger and probeChecklist hits setchecklists, both
// over the network, so this is slower than a normal admin read. It is still
// one gap at a time, triggered by a click — not a sweep.
export const maxDuration = 60;

/**
 * POST { phrase, sport } → everything derivable about onboarding this gap.
 *
 * Answers the question the Break Feed's gap list immediately raises: "so what
 * would it take to add this?" It derives what IS derivable — the CardHedger
 * set name, whether a checklist exists, the product line, the year — and is
 * explicit about what it cannot derive, rather than guessing.
 *
 * Deliberately NOT a create. See lib/break-feed-prepare.ts: `createProduct`
 * publishes to the consumer Research grid, and a product with no checklist, no
 * CH match and no pricing renders empty there. A human reviews the draft, and
 * the create path makes it INACTIVE.
 *
 * The high-value field is `ch_set_name`: CardHedger's set naming does not match
 * hobby naming, getting it wrong means matching silently finds nothing, and
 * `findCanonicalSet` already solves it — it had just never been wired to this.
 */
export async function POST(req: NextRequest) {
  const auth = await checkRole('admin', 'contributor');
  if (!auth) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  let body: { phrase?: unknown; sport?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Body must be JSON' }, { status: 400 });
  }

  const phrase = typeof body.phrase === 'string' ? body.phrase.trim() : '';
  if (!phrase) return NextResponse.json({ error: 'phrase required' }, { status: 400 });

  // `upcoming_breaks.sport` holds our own sport slug, so this is a lookup and
  // not an inference. A gap whose sport we do not carry resolves to null, which
  // prepareGap reports in `missing` rather than guessing — filing a product
  // under the wrong sport is worse than refusing to file it.
  const sportSlug = typeof body.sport === 'string' && body.sport !== 'non_sports'
    ? body.sport
    : null;

  let sportId: string | null = null;
  if (sportSlug) {
    const { data } = await supabaseAdmin
      .from('sports')
      .select('id')
      .eq('slug', sportSlug)
      .maybeSingle();
    sportId = data?.id ?? null;
  }

  try {
    const prepared = await prepareGap(phrase, sportSlug, sportId);
    return NextResponse.json(prepared);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Prepare failed';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
