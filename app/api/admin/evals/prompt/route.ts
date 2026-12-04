import { NextRequest, NextResponse } from 'next/server';
import { checkRole } from '@/lib/auth';
import { parseInsights } from '@/lib/insights-parser';
import { insightPromptFingerprint } from '@/lib/prompts/insight-prompt';
import { PROMPTS } from '@/lib/evals/prompt-registry';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST → the REAL text of a prompt, roster and all, without a model call.
 *
 * The admin surface could previously only link to `file:line`. That is not a
 * cop-out on anyone's part: these prompts are template literals interpolating
 * a ~2,900-player roster, and `docs/prompts.md` is explicit that a pasted copy
 * "would be wrong within a week". But the roster block is the part you cannot
 * read off the source, and it is where the Wemby misattribution lived — the
 * query cap silently dropped him from the list, so the prompt the model got
 * was not the prompt the file describes.
 *
 * So this renders through the same builder production calls, which is the only
 * version that cannot drift from what we send. No tokens; one roster query.
 *
 * Body: { id } — a prompt id from the registry. Only ids whose entry sets
 * `renderable` work; the rest honestly report that they have no builder yet.
 */
export async function POST(req: NextRequest) {
  const auth = await checkRole('admin', 'contributor');
  if (!auth) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const id = typeof body?.id === 'string' ? body.id : '';
  const entry = PROMPTS.find(p => p.id === id);

  if (!entry) {
    return NextResponse.json({ error: `Unknown prompt id "${id}"` }, { status: 400 });
  }
  if (!entry.renderable) {
    return NextResponse.json(
      {
        error:
          `"${entry.name}" has no prompt builder yet, so there is nothing to render ` +
          `that is guaranteed to match what we send. Read it at ${entry.file}` +
          `${entry.line ? `:${entry.line}` : ''}. Extracting it the way ` +
          `lib/prompts/insight-prompt.ts was extracted is what makes it renderable.`,
      },
      { status: 400 },
    );
  }

  try {
    // A visible placeholder, not a realistic capture: the narrative is the one
    // part of this prompt anybody can already read, and a real-looking one
    // invites reading the render as an example result rather than as the
    // scaffold. It has to be non-empty — parseInsights short-circuits with no
    // input before any roster work happens.
    const res = await parseInsights({
      narrative: '<<< YOUR CAPTURE TEXT GOES HERE >>>',
      renderPromptOnly: true,
    });

    const text = res.debug.renderedPrompt ?? '';
    return NextResponse.json({
      id: entry.id,
      name: entry.name,
      text,
      chars: text.length,
      // Rough, and labelled rough on the page. ~4 chars/token is the usual
      // English approximation; the real number is on an actual run's
      // input_tokens, which is why that column was kept.
      approxTokens: Math.round(text.length / 4),
      rosterSize: res.debug.rosterSize,
      productsCount: res.debug.productsCount,
      fingerprint: insightPromptFingerprint(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to render the prompt' },
      { status: 500 },
    );
  }
}
