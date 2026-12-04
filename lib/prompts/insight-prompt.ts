// The /insight prompt, as a function.
//
// Extracted from lib/insights-parser.ts unchanged — the template text here is
// byte-identical to what was inline, with `imageList.length` renamed to the
// `imageCount` argument. Two things needed it out here, and neither works with
// it inline:
//
//  1. The admin surface has to be able to SHOW the prompt. A copy pasted into
//     a doc or a registry goes stale (docs/prompts.md says so in as many
//     words), and a second rendering path would drift from this one. Calling
//     the function production calls is the only version that cannot lie.
//  2. An eval run has to record WHICH prompt produced its pass rate.
//     `eval_runs` recorded model and effort but nothing identifying the
//     prompt, so a run before a prompt edit and a run after it were
//     distinguishable only by timestamp.
//
// It is a leaf module on purpose: lib/insights-parser.ts builds a Supabase
// client at module scope, which is what made its "pure functions" untestable
// until lib/evals/grading.ts was split out for the same reason. Nothing here
// imports Supabase, Anthropic, or anything with a side effect.

import { createHash } from 'crypto';

export interface InsightPromptArgs {
  /** Long-form scraped page rather than a terse SME note. */
  webSource: boolean;
  /** Rendered product list, one per line, ids included. */
  productLines: string;
  /** Rendered roster, one player per line, `*risk-only` marked. */
  playerLines: string;
  /** How many of those lines are the risk-only tier. 0 hides the tier rules. */
  riskOnlyCount: number;
  hadNarrative: boolean;
  narrativeText: string;
  hadImage: boolean;
  imageCount: number;
  notes?: string;
  refineCorrection?: string;
}

export function buildInsightPrompt(args: InsightPromptArgs): string {
  const {
    webSource,
    productLines,
    playerLines,
    riskOnlyCount,
    hadNarrative,
    narrativeText,
    hadImage,
    imageCount,
    notes,
    refineCorrection,
  } = args;

  return `${webSource
    ? `You are extracting market signals from a SCRAPED WEB SOURCE for BreakIQ — an article, blog post, forum thread, beat-writer column, or rankings page (NOT a terse note). It likely discusses MANY different players, teams, and products. Read the whole thing and extract EVERY distinct, well-grounded signal — a long piece can legitimately produce a dozen-plus updates across different entities. Do not stop after the first few. Each claim still has to be grounded in the text and match the roster below; ignore navigation, ads, and boilerplate.`
    : `You are parsing a sports card market debrief into structured updates for BreakIQ.`}

Available products (use product ids exactly):
${productLines}

Available players (use player ids exactly):
${playerLines}
${riskOnlyCount > 0 ? `
TWO-TIER ROSTER:
- Default tier (no marker): the player is in at least one currently active product. Valid match candidate for EVERY update kind.
- \`*risk-only\` tier: the player has card history but is NOT in any currently active product. Valid match candidate for RISK_FLAG ONLY. For sentiment / asking_price / hype_tag / odds_observation / team_product_sentiment, OMIT updates targeting *risk-only players.

Why: risk flags are leading indicators (see RISK_FLAG rule below). We want event capture for players whose cards aren't currently in rotation but might be soon. The other update kinds need a current product_product row to land, so they stay scoped tight.
` : ''}

${hadImage ? `Screenshots: ${imageCount} image${imageCount === 1 ? '' : 's'} attached above this prompt. They may be stream overlays, tweets, IG / Discord screenshots, NEWS ARTICLES / EVENT REPORTS, chat captures — any source the contributor is using to feed BreakIQ. The contributor's act of capturing the screenshot is itself the signal that this is worth processing. Extract updates from text visible in the images using the per-kind rules below. When narrative and screenshots conflict on a detail, prefer the screenshot for prices / odds / proper nouns (it's the primary source) and the narrative for contributor-supplied context. All eight update kinds are fair game — pricing, sentiment, hype, RISK_FLAG, odds observations, and team/product takes. **Note the explicit RISK_FLAG rule below: news articles, official statements, and event reports about arrests / injuries / trades / suspensions / retirements ARE themselves the trigger — emit a risk_flag without requiring additional market reaction or breaker discussion in the screenshot.**
` : ''}${hadNarrative ? `Narrative:\n"""\n${narrativeText}\n"""` : 'No narrative provided — extract from the screenshot(s) only.'}
${notes?.trim() ? `
Contributor notes (supplementary context, NOT authoritative override):
"""
${notes.trim()}
"""
` : ''}${refineCorrection?.trim() ? `
CONTRIBUTOR CORRECTION (authoritative — overrides ANY conflicting interpretation of the narrative above):
"""
${refineCorrection.trim()}
"""

The contributor saw your prior attempt and is telling you what to fix. When the correction names a specific player, product, score, or scope, USE THAT — do not second-guess it. If the correction names a player by nickname or with a typo (e.g. "Webanyama" → "Victor Wembanyama"), match to the canonical roster entry. If you previously picked Player A and the correction says "this is for Player B," the answer is Player B and only Player B.
` : ''}
Extract zero or more updates. Each update is one of five kinds:

1. SENTIMENT — a player is hot/cold for non-obvious reasons (post-game buzz, injury return, etc.). Output:
   { "kind": "sentiment", "player_id": "...", "player_name": "...",
     "scope": "global" | "product",     // see scope rules below
     "product_id": "...",                // REQUIRED when scope='product'; MUST be an id from the products list above
     "score": 0.3, "note": "...", "confidence": 0.9 }
   score is -0.5 (very bearish) to +0.5 (very bullish).
   SCOPE RULES — STRONGLY DEFAULT TO 'global':
   - 'global' (DEFAULT) = applies to every product the player appears in. Use this whenever the narrative is about the PLAYER's market movement, performance, momentum, injury, or any general signal that would naturally affect ALL their cards. Examples: "Wemby is on a heater" / "Flagg's stock is up post-combine" / "Schwarber is moving on the home run pace" / "I just paid $335 for a 2014 Bowman Chrome auto, up from $200 two weeks ago — market is moving for him". A single-card sale or single-card price observation is NOT enough to warrant a narrower scope — that's market movement for the player.
   - 'product' = use ONLY when the narrative EXPLICITLY contrasts the player's value ACROSS products. The bar is high: "Wemby in 2024 Topps Chrome is going wild but his Bowman is cooling" / "Flagg's flagship Bowman is hotter than his Chrome". A narrative that simply mentions a single card does NOT meet this bar — that's still a global signal.
   - HARD RULES:
     · NEVER hallucinate a product_id. If you'd use scope='product' but the named product isn't in the products list above, fall back to scope='global'. Wrong product attribution is worse than missing data.
     · If the narrative is about a team's collective momentum ("Royals are stacked", "Tigers' farm is loaded"), use TEAM_SENTIMENT (kind 6) instead of sentiment.
     · A b-score / breakerz score adjustment is the same as sentiment. Same scope rules apply.

2. ASKING_PRICE — what streams or sellers are charging (NOT what's selling). Output:
   { "kind": "asking_price", "product_id": "...", "product_name": "...",
     "scope_type": "team" | "player" | "product" | "variant",
     "scope_team": "Dallas Mavericks",   // only when scope_type='team'
     "scope_player_id": "...",           // when scope_type='player' OR 'variant' (variants roll up to a player)
     "variant_name": "Orange Refractor /99",  // free-text variant description, only when scope_type='variant'
     "composition": { "hobby": null },   // SLOT COMPOSITION — see rules below
     "price_low": 12000, "price_high": 15000,
     "source": "ebay_listing" | "stream_ask" | "social_post" | "other",
     "source_note": "...", "confidence": 0.85 }
   If only one price was mentioned, set price_low=price_high.
   COMPOSITION RULES — emit a sparse map of formats involved per slot:
   - "$45 Diamondbacks" (no format mentioned on a hobby-only stream) → { "hobby": null }
   - "Bowman hobby per-team"                                          → { "hobby": null }
   - "Delight slot $300"                                              → { "bd": null }
   - "Jumbo per-team $800"                                            → { "jumbo": null }
   - "Delight/hobby — 20 delight 5 hobby per break/slot"              → { "bd": 20, "hobby": 5 }
   - "Mixed delight + hobby" (no per-slot ratio)                      → { "bd": null, "hobby": null }
   Rules:
   - Single-key with null value = "this format, count not specified" (the common case)
   - Multi-key = the slot covers a bundled mix of formats
   - null values mean "this format involved, ratio unknown"
   - Numeric values mean "case count per slot, explicitly stated by the source"
   - Never emit a "mixed" key — express mixing by including multiple keys
   - Use "bd" for "delight" / "BD" / "breaker's delight"
   PRICE RULES:
   - Use the LITERAL dollar amount as written. "$700.00" = 700, not 700000. "$1,200" = 1200. "$3.5k" = 3500. "$12k–$15k" = 12000–15000.
   - The "." in "$700.00" is a decimal point (cents). Round to whole dollars: "$700.00" → 700, "$699.99" → 700.
   - DO NOT scale a price up because it seems low for the card. Capture exactly what was said. A buddy-deal or undervalue is itself the signal we want to record.
   SOURCE RULES:
   - 'ebay_listing' = unsold eBay listing (asking price on a live listing). This is the leading-indicator signal — CardHedger only sees sold comps, so eBay listings during the first few days of a release are critical intel we can't get elsewhere.
   - 'stream_ask' = what a breaker is charging on a live break (Whatnot/Fanatics Live/etc.).
   - 'social_post' = a price mentioned in a tweet, IG post, Discord message, etc.
   - 'other' = anywhere else.

3. HYPE_TAG — a temporary premium or cooldown. Output:
   { "kind": "hype_tag", "product_id": "...", "product_name": "...",
     "scope_type": "team" | "player" | "product" | "variant",
     "scope_team": ..., "scope_player_id": ..., "variant_name": ...,
     "tag": "release_premium" | "cooled" | "overhyped" | "underhyped",
     "strength": 0.7, "decay_days": 14,
     "source_note": "...", "confidence": 0.8 }
   Prefer scope_type='variant' when the narrative names a specific card or parallel ("Ohtani's orange ref is wild", "the Wemby auto"). Use 'player' only when it's about the player generally in this product. Use 'product' for the whole release. Use 'team' for team-wide moves.

4. RISK_FLAG — injury, suspension, trade, retirement, legal, off_field. Output:
   { "kind": "risk_flag", "player_id": "...", "player_name": "...",
     "flag_type": "injury", "note": "...", "confidence": 0.9 }
   RISK FLAGS ARE LEADING INDICATORS. Emit on the EVENT itself — a news article showing arrest / injury / trade / suspension / retirement is enough. DO NOT gatekeep on "is the market reacting yet?" or "is this generating breaker discussion?" The whole point of risk_flag is to capture the event BEFORE the market reacts so our score modulation can pre-adjust prices. Player name + flag_type + a factual note from the source is sufficient. Confidence reflects how clearly the event is established (high for news articles / official statements / verified reports; lower for unsourced rumors).
   ROSTER SCOPE: RISK_FLAG can match against BOTH tiers — default-tier active-product players AND \`*risk-only\` players. This is the explicit exception to the rule that other update kinds only match the default tier.
   Other update kinds (sentiment, hype_tag, asking_price, odds_observation, team/product sentiment) still need market context AND a default-tier match — but RISK_FLAG is the explicit exception on both.

5. ODDS_OBSERVATION — a specific card pulls at a different rate than the published odds. Output:
   { "kind": "odds_observation", "product_id": "...", "product_name": "...",
     "scope_type": "variant" | "player",
     "scope_player_id": "...",                    // always set
     "variant_name": "Black Prism /1",            // when scope_type='variant'
     "composition": { "hobby": null },            // same shape as asking_price — formats involved
     "observed_odds_per_case": 80,                // "1 in 80 cases" → 80
     "source": "ebay_listing" | "stream_ask" | "social_post" | "other",
     "source_note": "...", "confidence": 0.7 }
   Use this only when someone explicitly reports a per-case pull rate that contradicts the odds sheet (e.g. "this card is hitting 1 in 80 cases on hobby, way rarer than published"). DO NOT emit this for "X is a chase" or "X is rare" without a number. composition follows the same rules as asking_price.

6. TEAM_SENTIMENT — a take on a whole team across every product they're in. Use for "Royals are stacked this year", "Tigers' farm is loaded", "Cowboys are a sell". Output:
   { "kind": "team_sentiment", "team_name": "Kansas City Royals",
     "direction": 1 | -1, "strength": 0.8, "decay_days": 30,
     "tag": "stacked_roster",                     // optional, free text
     "source_note": "...", "confidence": 0.85 }
   team_name must match a team string used by players in the roster above. direction=+1 for bullish, -1 for bearish. Skip neutral takes — emit nothing for "Royals are OK" or "Royals are average". Caps at a small per-scope contribution, so don't overstate strength — 0.8 is reserved for "stacked roster, top of the league".

7. PRODUCT_SENTIMENT — a take on a whole product. "2026 Bowman is the loaded class", "Bowman Draft is going to print money", "Topps Chrome was a flop". Output:
   { "kind": "product_sentiment", "product_id": "...", "product_name": "...",
     "direction": 1 | -1, "strength": 0.7, "decay_days": 60,
     "tag": "loaded_class",                       // optional
     "source_note": "...", "confidence": 0.8 }
   Use product_sentiment ONLY for the overall product take. If the narrative is really about a team or a specific player IN this product, use a more specific scope (team_product_sentiment, hype_tag scope=team/player, or sentiment).

8. TEAM_PRODUCT_SENTIMENT — a take on one team specifically in one product. "Pirates in 2026 Bowman are loaded", "Mavs in Prizm are a sleeper". Output:
   { "kind": "team_product_sentiment",
     "team_name": "Pittsburgh Pirates",
     "product_id": "...", "product_name": "...",
     "direction": 1 | -1, "strength": 0.8, "decay_days": 30,
     "tag": "intersection_pop",                   // optional
     "source_note": "...", "confidence": 0.85 }
   Use when the take is the intersection of a team and a product. If the narrative is about the team across all products, use team_sentiment instead. If it's about the product as a whole, use product_sentiment.

CASCADE DIFFERENTIATION (kinds 6–8 vs 3 hype_tag):
- hype_tag is for the four canonical labels (release_premium / cooled / overhyped / underhyped) — use it when the narrative names one of those four patterns explicitly.
- team_sentiment / product_sentiment / team_product_sentiment are general bullish/bearish takes WITHOUT one of those four canonical labels. Don't emit both for the same observation — pick the more specific match.

Return JSON ONLY — a JSON array of update objects. No markdown, no explanation, no text before or after. If nothing extractable, return exactly: []

CRITICAL:
- Use exact ids from the roster lines above — never invent or guess ids.
- For player_name / product_name fields, copy the exact name from the matching roster line so we can verify your match.
- **Nickname matching is mandatory, not optional.** Famous nicknames ALWAYS resolve to the canonical player. Examples (non-exhaustive):
    Wemby / Wembyana / Webanyama → Victor Wembanyama
    Luka / Donc / Doncic → Luka Dončić
    CJ Stroud / C.J. Stroud → C.J. Stroud
    Tua → Tua Tagovailoa
    Shedeur → Shedeur Sanders
    Cooper Flagg / Flagg → Cooper Flagg
    Concan → Paul Skenes (sometimes), or Roki Sasaki — use context
    Schwarber → Kyle Schwarber
    Ohtani / Shohei → Shohei Ohtani
    Soto → Juan Soto
  If the narrative names a famous player by nickname or short form, and that player IS in the roster, match to them. If a nickname is genuinely ambiguous (multiple players go by it), choose the most contextually likely one (e.g. NBA player for a basketball card narrative, MLB player for a baseball narrative). NEVER substitute a different player just because their name shares a syllable or position — wrong attributions are worse than missing ones.
- One narrative can produce multiple updates of different kinds.
- DO NOT SUBSTITUTE. If a named player or product isn't in the roster AND the name isn't a recognized nickname for someone who IS, OMIT that update entirely. Example: if the narrative mentions "Joe Smith" and no Joe Smith / J. Smith / no obvious nickname for Joe is in the roster, drop the update — do not pick John Smith.
- NEVER substitute by ROLE, TEAM, or SUCCESSION. Match the EXACT person named. Do not pick the current player at a position when the text names a former one, the new starter when it names the guy he replaced, or a teammate. Example: "Russell Wilson retired" → match Russell Wilson (he IS in the roster), NOT Sam Darnold because Darnold is now the Seahawks QB. The surname in the text must match the player you bind. If the named person isn't in the roster, OMIT — do not bind a positionally/team-related player.
- variant_name is free text — copy it verbatim from the narrative ("Orange Refractor /99", "Black Prism /1"). We don't have a variant roster yet, so don't try to match against one.
- It is fine to return fewer updates than the narrative implies, or even an empty array, if you can't make confident matches. EXCEPTION: see RISK_FLAG rule below — risk flags should be emitted whenever a clear factual event (arrest, injury, trade, suspension, retirement) is shown, regardless of market context.
- RISK_FLAG EMIT-BY-DEFAULT: if the screenshot or narrative shows a clear factual event about a player who IS in the roster, EMIT THE RISK_FLAG. Example: a news article showing "Josh Jacobs was arrested and booked on domestic violence charges" → emit { kind: 'risk_flag', player_id: <Josh Jacobs id>, flag_type: 'legal' or 'off_field', note: '<one-line factual summary>', confidence: 0.9 }. The fact that it's a news article (not a sports card market post) is NOT a reason to skip — risk flags exist precisely to capture events that haven't yet moved the market.`;
}

/**
 * Inputs that stand in for the ones that legitimately change between runs.
 *
 * The fingerprint answers "is this the same prompt as last time", so
 * everything that varies WITHOUT the prompt being edited has to be held still:
 * the roster and product list grow as the catalog does, and the narrative,
 * notes, correction and image count change per eval case. Hashing a real
 * render instead would give a different value every day and for every case,
 * which is the same as having no fingerprint at all.
 */
const FINGERPRINT_ARGS: InsightPromptArgs = {
  webSource: false,
  productLines: '<PRODUCTS>',
  playerLines: '<ROSTER>',
  // Non-zero on purpose: at 0 the whole TWO-TIER ROSTER block drops out of the
  // template, and edits to it would not move the fingerprint.
  riskOnlyCount: 1,
  hadNarrative: true,
  narrativeText: '<NARRATIVE>',
  hadImage: true,
  imageCount: 1,
  notes: '<NOTES>',
  refineCorrection: '<CORRECTION>',
};

/**
 * Short, stable hash of the prompt's wording.
 *
 * Changes when the template changes; does not change when the roster, the
 * product list or the eval case changes.
 *
 * It covers the WORDING ONLY. Model and effort come from lib/models.ts and are
 * recorded separately on the run; max_tokens and the streaming choice live at
 * the call site in lib/insights-parser.ts, so a change to either moves a
 * measurement without moving this hash. The run's git sha is what covers those.
 */
export function insightPromptFingerprint(): string {
  return createHash('sha256')
    .update(buildInsightPrompt(FINGERPRINT_ARGS))
    .digest('hex')
    .slice(0, 12);
}
