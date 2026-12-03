import { NextRequest, NextResponse } from 'next/server';
import { MODELS, EFFORT } from '@/lib/models';
import { supabaseAdmin } from '@/lib/supabase';
import { checkRole } from '@/lib/auth';

export const maxDuration = 30;

/**
 * One row of the global player select below. supabase-js infers the `sport`
 * embed as an array, because the select string carries no cardinality;
 * PostgREST returns a single object for a many-to-one embed, which is what
 * `p.sport?.name` reads.
 */
type GlobalPlayerRow = {
  id: string;
  name: string;
  team: string | null;
  sport: { name: string | null } | null;
};

export async function POST(req: NextRequest) {
  const auth = await checkRole('admin', 'contributor');
  if (!auth) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  try {
    const { narrative } = await req.json();
    if (!narrative?.trim()) {
      return NextResponse.json({ error: 'narrative required' }, { status: 400 });
    }

    // Fetch ALL players across all products
    const { data: players } = await supabaseAdmin
      .from('players')
      .select('id, name, team, sport:sports(name)')
      .order('name');

    if (!players?.length) {
      return NextResponse.json({ error: 'No players found in database' }, { status: 404 });
    }

    const roster = players as unknown as GlobalPlayerRow[];

    const rosterLines = roster
      .map(p => `- ${p.name} (${p.team || 'N/A'}, ${p.sport?.name ?? ''}) [id: ${p.id}]`)
      .join('\n');

    const prompt = `You are analyzing a sports card market debrief for ALL players across ALL products.

Here is the full player database:
${rosterLines}

The team has submitted the following market observations:
"""
${narrative.trim()}
"""

Find players from the database who are clearly mentioned in the narrative. Common nicknames are acceptable (e.g. "Wemby" = "Victor Wembanyama"), but ONLY match to a player if you are confident.

For each matched player, determine:
- player_id: copy the exact id from the roster line above — do not invent or modify IDs
- player_name: copy the exact name from the roster line above
- suggested_score: a float from -0.5 (very bearish/cold) to +0.5 (very bullish/hot), based on sentiment
- reason_note: a single sentence drawn directly from the narrative that captures WHY
- confidence: 0.0–1.0, how confident you are this mention refers to this specific player

Return JSON only — no explanation, no markdown fences, no text before or after the array:
[
  { "player_id": "...", "player_name": "...", "suggested_score": 0.3, "reason_note": "...", "confidence": 0.9 }
]

IMPORTANT: Only include players explicitly mentioned. If no players are clearly mentioned, return exactly: []`;

    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    const message = await client.messages.create({
      model: MODELS.extract,
      output_config: { effort: EFFORT.extract },
      max_tokens: 1024,
      messages: [{ role: 'user', content: prompt }],
    }, { timeout: 25_000 });

    const raw = (message.content[0] as { type: string; text: string }).text.trim();

    const arrayMatch = raw.match(/\[[\s\S]*\]/);
    if (!arrayMatch) {
      return NextResponse.json({ results: [] });
    }

    let parsed: Array<{
      player_id: string;
      player_name: string;
      suggested_score: number;
      reason_note: string;
      confidence: number;
    }>;

    try {
      parsed = JSON.parse(arrayMatch[0]);
    } catch {
      return NextResponse.json({ results: [] });
    }

    // Validate player_ids are real
    const validIds = new Set(roster.map(p => p.id));
    const nameMap = new Map(roster.map(p => [p.id, p.name] as const));

    const validated = parsed
      .filter(r => validIds.has(r.player_id))
      .map(r => {
        const actualName = nameMap.get(r.player_id) ?? '';
        const nameMismatch = actualName.toLowerCase() !== r.player_name.toLowerCase();
        return {
          ...r,
          player_name: actualName || r.player_name,
          confidence: nameMismatch ? Math.min(r.confidence, 0.4) : r.confidence,
        };
      });

    return NextResponse.json({ results: validated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
