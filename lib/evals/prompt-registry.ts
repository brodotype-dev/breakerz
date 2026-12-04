// Every prompt we send Claude, as data.
//
// This mirrors docs/prompts.md — that file stays the prose reference, this is
// the machine-readable copy the admin surface renders. Keeping both means the
// doc can explain *why* a prompt is shaped the way it is while the UI can
// show, at a glance, the thing the doc cannot: which prompts are measured and
// which are judgement calls.
//
// `lib/models.ts` is explicit that today the answer is "all judgement calls":
// "No evals exist yet, so these are judgement calls, not measurements." The
// `evalSuite` field is how that stops being true one prompt at a time.
//
// When you add or move a prompt, update this list and docs/prompts.md
// together. It is a manifest, not an index built by scanning — a scanner
// would have to guess which `messages.create` calls are prompts worth naming.

import { MODELS, EFFORT } from '@/lib/models';

export interface PromptEntry {
  /** Stable id, used in URLs and eval suite names. */
  id: string;
  name: string;
  /** Which MODELS / EFFORT key it routes through. */
  modelKey: keyof typeof MODELS;
  /** Where the live wording lives. */
  file: string;
  /** Approximate line, as docs/prompts.md records it. */
  line?: number;
  maxTokens: string;
  /** What it does, in one line. */
  what: string;
  /** Why it is shaped that way, or what it is fenced against. */
  note?: string;
  /** The eval suite covering it, or null when it is unmeasured. */
  evalSuite: string | null;
  /** True for output a user reads directly — a regression here is visible. */
  userFacing?: boolean;
  /**
   * True when the prompt has an extracted builder, so the admin surface can
   * render the real text (roster included) via POST /api/admin/evals/prompt.
   *
   * Everything else is still a template literal inline at `file:line`. That is
   * not laziness: rendering one means extracting the template into a leaf
   * module so there is exactly one code path building it, which is what
   * lib/prompts/insight-prompt.ts is. A second rendering path would drift from
   * the one production uses, and then the page would be confidently wrong —
   * worse than a `file:line` pointer that is at least honest.
   */
  renderable?: boolean;
}

export const PROMPTS: PromptEntry[] = [
  {
    id: 'insight_parse',
    name: 'Insight parse',
    modelKey: 'matcher',
    file: 'lib/insights-parser.ts',
    maxTokens: '2048 · 16000 heavy',
    what: 'Discord /insight — turns a narrative or screenshot into sentiment, asking-price, hype and risk-flag updates.',
    note: 'The biggest prompt we have. Every misattribution incident lived here: the roster query cap that hid Wemby, Haiku substituting Sam Darnold for Russell Wilson, and the "3D-37" card code resolving as a player.',
    evalSuite: 'insight_replay',
    renderable: true,
  },
  {
    id: 'break_price_parse',
    name: 'Break-price parse',
    modelKey: 'matcher',
    file: 'lib/insights-parser.ts',
    maxTokens: '16000',
    what: 'Discord /break-price — reads a slot price sheet, often from screenshots, into per-slot asking prices.',
    note: 'Streams on a single 220s attempt inside a 300s function cap, so there is no room for a thinking budget. Image-backed captures cannot be replayed: Discord CDN URLs expire in ~24h.',
    evalSuite: null,
  },
  {
    id: 'verdict',
    name: 'Verdict — BUY / HOLD / PASS',
    modelKey: 'verdict',
    file: 'lib/analysis.ts',
    line: 540,
    maxTokens: '350',
    what: 'The 2–3 sentence take on a break, shown next to the signal badge.',
    note: 'The only user-facing prose we generate. With the observation flag on, recent competitor asks are spliced in under grounding rules: never name a breaker or platform, never invent an observation.',
    evalSuite: null,
    userFacing: true,
  },
  {
    id: 'card_match',
    name: 'Card match — Claude rung',
    modelKey: 'cardMatch',
    file: 'lib/cardhedger.ts',
    line: 790,
    maxTokens: '128',
    what: 'Last resort in the match ladder, after exact / synonym / number / card-code all miss.',
    note: 'Returns JSON only. `description` is the documented tie-breaker when two CH cards share set, number and variant — the Murakami base RC vs Red Rookie Redemption case.',
    evalSuite: null,
  },
  {
    id: 'editorial_extract',
    name: 'Editorial extract',
    modelKey: 'extract',
    file: 'lib/editorial-parser.ts',
    line: 91,
    maxTokens: '2048',
    what: 'Reads a Beckett/Topps-style article into market observations.',
    note: 'Deliberately fenced: may emit only market-observation kinds, never sentiment and never prices.',
    evalSuite: null,
  },
  {
    id: 'slab_parse',
    name: 'Slab / listing parse (vision)',
    modelKey: 'extract',
    file: 'app/api/card-lookup/route.ts',
    line: 55,
    maxTokens: '300',
    what: 'Pulls card details off an auction screenshot or cert image before PSA verification.',
    evalSuite: null,
  },
  {
    id: 'bets_debrief_product',
    name: 'Bets debrief — per product',
    modelKey: 'extract',
    file: 'app/api/admin/parse-bets-debrief/route.ts',
    line: 53,
    maxTokens: '1024',
    what: 'Turns a written debrief into per-player structured rows.',
    evalSuite: null,
  },
  {
    id: 'bets_debrief_global',
    name: 'Bets debrief — global',
    modelKey: 'extract',
    file: 'app/api/admin/parse-bets-global/route.ts',
    line: 32,
    maxTokens: '1024',
    what: 'Same, across all players and products.',
    evalSuite: null,
  },
  {
    id: 'anchor_configurator',
    name: 'Anchor configurator',
    modelKey: 'configurator',
    file: 'app/api/admin/anchor-config/route.ts',
    line: 389,
    maxTokens: '1536',
    what: 'Proposes regex anchor patterns from a plain-English description of which variants should price a product.',
    note: 'The only true back-and-forth chat, and the only one using a real `system:` prompt — the others put everything in the user turn.',
    evalSuite: null,
    userFacing: true,
  },
];

export interface PromptWithConfig extends PromptEntry {
  model: string;
  effort: string;
}

/** The registry resolved against the live model + effort registry. */
export function promptsWithConfig(): PromptWithConfig[] {
  return PROMPTS.map(p => ({
    ...p,
    model: MODELS[p.modelKey],
    effort: EFFORT[p.modelKey],
  }));
}

export function promptCoverage(): { total: number; covered: number; userFacingUncovered: number } {
  return {
    total: PROMPTS.length,
    covered: PROMPTS.filter(p => p.evalSuite !== null).length,
    userFacingUncovered: PROMPTS.filter(p => p.userFacing && p.evalSuite === null).length,
  };
}
