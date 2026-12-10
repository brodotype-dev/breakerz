import { NextResponse } from 'next/server';
import { MODELS, EFFORT } from '@/lib/models';
import Anthropic from '@anthropic-ai/sdk';
import { pricesByCert, searchCards, getAllPrices, getComps } from '@/lib/cardhedger';
import { getCertByNumber } from '@/lib/psa';
import { createClient } from '@/lib/supabase-server';
import { checkUsage, consumeUsage, type UsageResult } from '@/lib/usage';

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user && process.env.NODE_ENV !== 'development') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Checked now, charged only on a successful lookup — see lib/usage.ts.
  let usage: UsageResult | null = null;
  if (user) {
    usage = await checkUsage(user.id);
    if (!usage.allowed) {
      return NextResponse.json({ error: 'Usage limit reached', upgrade: true, plan: usage.plan }, { status: 403 });
    }
  }

  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  try {
    const body = await req.json();

    // ── Mode 1: Parse a screenshot with Claude vision ──────────────
    if (body.action === 'parse') {
      const { imageBase64, mediaType } = body as {
        imageBase64: string;
        mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
      };

      if (!imageBase64) {
        return NextResponse.json({ error: 'imageBase64 required' }, { status: 400 });
      }

      const message = await client.messages.create({
        model: MODELS.extract,
        output_config: { effort: EFFORT.extract },
        max_tokens: 300,
        messages: [{
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: mediaType ?? 'image/jpeg',
                data: imageBase64,
              },
            },
            {
              type: 'text',
              text: `Extract sports card details from this auction or marketplace listing screenshot.

Return JSON only — no explanation, no markdown:
{
  "playerName": "player full name",
  "setName": "card set or product name",
  "year": "card year as 4-digit string",
  "cardNumber": "card number if visible, else empty string",
  "variant": "parallel or insert variant name if any, empty string if base card",
  "gradingCompany": "PSA, BGS, SGC, or empty string if raw/ungraded",
  "grade": "numeric grade e.g. 10, 9.5, 9, empty string if ungraded",
  "certNumber": "PSA/BGS/SGC certification number if visible, else empty string"
}

Use empty strings for any field not visible or not applicable.`,
            },
          ],
        }],
      });

      const raw = (message.content[0] as { type: string; text: string }).text.trim();
      const json = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
      const parsed = JSON.parse(json);
      if (usage) await consumeUsage(usage);
      return NextResponse.json(parsed);
    }

    // ── Mode 2a: Cert lookup ─────────────────────────────────────────
    if (body.action === 'cert') {
      const { cert, grader, expectedPlayer, expectedYear } = body as {
        cert: string; grader?: string; expectedPlayer?: string; expectedYear?: string;
      };
      if (!cert) return NextResponse.json({ error: 'cert required' }, { status: 400 });

      const certTrimmed = cert.trim();
      const isPSA = !grader || grader.toUpperCase() === 'PSA';

      // Step 1: PSA lookup for authoritative identity + pop data
      let psaCert = null;
      let psaError: string | null = null;
      if (isPSA) {
        try {
          const psaResult = await getCertByNumber(certTrimmed);
          psaCert = psaResult?.PSACert ?? null;
        } catch (err) {
          psaError = err instanceof Error ? err.message : String(err);
          console.error('[card-lookup] PSA API failed:', psaError);
        }
      }

      // Step 1b: cross-check PSA's identity against the parsed-from-image identity.
      // If they disagree on player or year, the cert number was almost certainly
      // misread — short-circuit before we render someone else's comps.
      if (psaCert && (expectedPlayer || expectedYear)) {
        const playerOk = playerMatches(expectedPlayer, psaCert.Subject);
        const yearOk = yearMatches(expectedYear, psaCert.Year);
        if (!playerOk || !yearOk) {
          // Deliberately NOT charged: this is a 200 but it carries no price —
          // it tells the caller the cert was misread so they can re-enter it,
          // and that retry is the call worth billing.
          return NextResponse.json({
            source: 'cert',
            psaVerified: true,
            psaCert,
            psaError: null,
            certInfo: { grader: 'PSA', cert: certTrimmed, grade: psaCert.CardGrade, description: psaCert.GradeDescription },
            card: null,
            allPrices: [],
            comps: [],
            matchedPrice: null,
            matchedGrade: '',
            mismatch: {
              kind: !playerOk && !yearOk ? 'both' : !playerOk ? 'player' : 'year',
              expectedPlayer: expectedPlayer ?? null,
              expectedYear: expectedYear ?? null,
              psaPlayer: psaCert.Subject,
              psaYear: psaCert.Year,
            },
          });
        }
      }

      // Step 2: derive card identity — PSA first, fall back to CH cert lookup
      let playerName = psaCert?.Subject ?? null;
      const year = psaCert?.Year ?? null;
      let brand = psaCert?.Brand ?? null;
      let cardNum = psaCert?.CardNumber ?? null;
      let variety = psaCert?.Variety ?? null;
      const certInfo = psaCert
        ? { grader: 'PSA', cert: certTrimmed, grade: psaCert.CardGrade, description: psaCert.GradeDescription }
        : { grader: grader ?? '', cert: certTrimmed, grade: '', description: '' };

      // If PSA failed, try CH cert lookup for identity
      type CardShape = { card_id: string; description: string; player: string; set: string; number: string; variant: string; image: string; category: string };
      let card: CardShape | null = null;

      if (!playerName) {
        try {
          const chData = await pricesByCert(certTrimmed);
          if (chData.card) {
            playerName = chData.card.player;
            brand = chData.card.set;
            cardNum = chData.card.number;
            variety = chData.card.variant;
            card = { ...chData.card };
          }
          if (!certInfo.grade && chData.cert_info?.grade) {
            certInfo.grade = chData.cert_info.grade;
            certInfo.description = chData.cert_info.description;
            certInfo.grader = chData.cert_info.grader;
          }
        } catch {
          // CH cert lookup failed too
        }
      }

      // Step 3: search CH by card identity to get card_id for market-wide pricing
      let allPrices: Array<{ grade: string; price: string }> = [];
      let comps: Array<{ sale_price: number; sale_date: string; grade: string; platform: string }> = [];
      let matchedPrice: { grade: string; price: number } | null = null;

      if (playerName) {
        const query = [playerName, year, brand, cardNum, variety].filter(Boolean).join(' ');
        try {
          const searchResult = await searchCards(query);
          const found = searchResult.cards?.[0];
          if (found) {
            const foundRaw = found as unknown as Record<string, unknown>;
            if (!card) {
              card = {
                card_id: found.card_id,
                description: [year, brand, cardNum].filter(Boolean).join(' '),
                player: playerName,
                set: brand ?? '',
                number: cardNum ?? '',
                variant: variety ?? '',
                image: (foundRaw.image ?? '') as string,
                category: (foundRaw.category ?? psaCert?.Category ?? '') as string,
              };
            }

            const gradeStr = certInfo.grade
              ? `${certInfo.grader || 'PSA'} ${certInfo.grade}`
              : 'Raw';

            const [pricesResult, compsResult] = await Promise.allSettled([
              getAllPrices(found.card_id),
              getComps(found.card_id, 90, gradeStr, 20),
            ]);

            allPrices = pricesResult.status === 'fulfilled' ? (pricesResult.value.prices ?? []) : [];
            comps = compsResult.status === 'fulfilled' ? (compsResult.value.comps ?? []) : [];

            const gradeNum = certInfo.grade;
            const rawMatch = gradeNum
              ? (allPrices.find(p => p.grade.toLowerCase().includes(gradeNum.toLowerCase())) ?? allPrices[0] ?? null)
              : (allPrices[0] ?? null);
            matchedPrice = rawMatch ? { grade: rawMatch.grade, price: parseFloat(String(rawMatch.price)) } : null;
          }
        } catch {
          // Search failed — return identity data without prices
        }
      }

      // PSA down AND the CH cert lookup empty resolves to nothing at all —
      // a 200 carrying no identity and no prices, which is not a lookup.
      if (usage && (psaCert !== null || card !== null)) await consumeUsage(usage);

      return NextResponse.json({
        source: 'cert',
        psaVerified: psaCert !== null,
        psaCert: psaCert ?? null,
        psaError,
        certInfo,
        card,
        allPrices,
        comps,
        matchedPrice,
        matchedGrade: certInfo.grade ? `${certInfo.grader || 'PSA'} ${certInfo.grade}` : 'Unknown',
      });
    }

    // ── Mode 2b: Name-based fallback — when cert isn't available ───
    if (body.action === 'price') {
      const { playerName, setName, year, cardNumber, variant, gradingCompany, grade } = body as {
        playerName: string; setName: string; year: string; cardNumber: string;
        variant: string; gradingCompany: string; grade: string;
      };

      if (!playerName) return NextResponse.json({ error: 'playerName required' }, { status: 400 });

      const query = [playerName, year, setName, cardNumber, variant].filter(Boolean).join(' ');
      const searchResult = await searchCards(query);
      const card = searchResult.cards?.[0];
      if (!card) return NextResponse.json({ error: 'No matching card found in CardHedger' }, { status: 404 });

      const searchPrices = (card as unknown as { prices?: Array<{ grade: string; price: string }> }).prices ?? [];

      const gradeString = gradingCompany && grade ? `${gradingCompany} ${grade}` : 'Raw';
      const [pricesResult, compsResult] = await Promise.allSettled([
        getAllPrices(card.card_id),
        getComps(card.card_id, 90, gradeString, 20),
      ]);

      const allPrices = pricesResult.status === 'fulfilled'
        ? (pricesResult.value.prices ?? [])
        : searchPrices;

      const comps = compsResult.status === 'fulfilled'
        ? (compsResult.value.comps ?? [])
        : [];

      const matchedPrice = allPrices.find(p =>
        p.grade.toLowerCase().includes((grade ?? '').toLowerCase()) &&
        (gradingCompany ? p.grade.toLowerCase().includes(gradingCompany.toLowerCase()) : true)
      ) ?? allPrices[0] ?? null;

      const cardRaw = card as unknown as Record<string, unknown>;

      if (usage) await consumeUsage(usage);

      return NextResponse.json({
        source: 'search',
        card: {
          card_id: card.card_id,
          player_name: (cardRaw.player ?? cardRaw.player_name ?? '') as string,
          set_name: (cardRaw.set ?? cardRaw.set_name ?? '') as string,
          year: (cardRaw.year ?? '') as string,
          number: card.number,
          variant: card.variant,
          rookie: card.rookie,
          image: (cardRaw.image ?? '') as string,
        },
        allPrices,
        comps,
        matchedGrade: gradeString,
        matchedPrice: matchedPrice ? { grade: matchedPrice.grade, price: parseFloat(String(matchedPrice.price)) } : null,
      });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (err) {
    console.error('[card-lookup]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 }
    );
  }
}

function normalizePlayer(s: string | null | undefined): string {
  return (s ?? '').toLowerCase().replace(/[^a-z]/g, '');
}

function playerMatches(parsed: string | undefined, psa: string | undefined): boolean {
  const a = normalizePlayer(parsed);
  const b = normalizePlayer(psa);
  if (!a || !b) return true;
  return a === b || a.includes(b) || b.includes(a);
}

function yearMatches(parsed: string | undefined, psa: string | undefined): boolean {
  const a = (parsed ?? '').match(/\d{4}/)?.[0];
  const b = (psa ?? '').match(/\d{4}/)?.[0];
  if (!a || !b) return true;
  return a === b;
}
