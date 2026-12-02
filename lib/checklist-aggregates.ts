// Shared player-aggregate computation for the checklist import flow.
//
// The server's POST /api/admin/import-checklist computes these aggregates
// from the full sections array in a single request. When the import is too
// large for Vercel's 4.5 MB Function ingress, the client splits the cards
// across multiple requests — but the player + player_product upserts have
// to be invariant across batches (`hobby_sets` / `bd_only_sets` are sums,
// not values that should change per batch).
//
// To make that work, the client computes these aggregates ONCE locally over
// the full dataset, then sends them with every chunk as `playersOverride`.
// The server uses the override directly when present and skips its own
// per-section accumulation. This file is the single source of truth for the
// aggregation logic.

import type { ParsedCard } from './checklist-parser';

export type SectionInput = {
  sectionName: string;
  hobbySets: number;
  bdSets: number;
  cards: ParsedCard[];
};

export type PlayerAggregate = {
  name: string;
  team: string;
  hobbySets: number;
  bdSets: number;
  isRookie: boolean;
  hasBaseAppearance: boolean;
  // Union of every card_number this player appears under, across all sections.
  // Persisted on player_products.checklist_card_numbers so the hydrate flow
  // can scope CH variant attachment to what's actually in this product.
  cardNumbers: string[];
};

const isBaseShapedCardNumber = (n: string | undefined): boolean => {
  if (!n) return false;
  return /^(?:[A-Z]+-)?\d+$/.test(n);
};

const isBaseSectionName = (name: string): boolean => {
  if (/autograph/i.test(name)) return false;
  if (/variation/i.test(name)) return false;
  return /^(Base($|\s|-)|Chrome\s+Prospects?($|\s|-))/i.test(name);
};

export function computePlayerAggregates(sections: SectionInput[]): PlayerAggregate[] {
  // Per-(name, team) accumulator for hobby_sets / bd_sets. A player can
  // appear under different teams across sections (rare; typically empty
  // string vs. populated). The Set-totals key uses both fields; the final
  // dedupe-by-name pass below keeps the most populated team string.
  const playerSetTotals = new Map<string, {
    name: string; team: string; hobbySets: number; bdSets: number; isRookie: boolean;
  }>();
  const playerHasBaseAppearance = new Map<string, boolean>();
  const playerCardNumbers = new Map<string, Set<string>>();

  for (const section of sections) {
    for (const card of section.cards) {
      // Normalize the name (strip glued card-number prefix) and skip rows that
      // aren't real players (section headers, stray numbers, subset codes) so
      // they never become player rows. See normalizePlayerName / isNonPlayerName.
      const name = normalizePlayerName(card.playerName);
      if (isNonPlayerName(name)) continue;

      const key = `${name}||${card.team ?? ''}`;
      const existing = playerSetTotals.get(key);
      playerSetTotals.set(key, {
        name,
        team: card.team ?? existing?.team ?? '',
        hobbySets: (existing?.hobbySets ?? 0) + section.hobbySets,
        bdSets: (existing?.bdSets ?? 0) + section.bdSets,
        isRookie: card.isRookie || (existing?.isRookie ?? false),
      });

      const isBaseCard = isBaseShapedCardNumber(card.cardNumber) && isBaseSectionName(section.sectionName);
      if (isBaseCard) playerHasBaseAppearance.set(name, true);
      else if (!playerHasBaseAppearance.has(name)) {
        playerHasBaseAppearance.set(name, false);
      }

      if (card.cardNumber) {
        const nums = playerCardNumbers.get(name) ?? new Set<string>();
        nums.add(card.cardNumber);
        playerCardNumbers.set(name, nums);
      }
    }
  }

  // Dedupe by name across (name, team) keys — same player with empty vs.
  // populated team merges into the most-complete record.
  const playersByName = new Map<string, PlayerAggregate>();
  for (const p of playerSetTotals.values()) {
    const existing = playersByName.get(p.name);
    playersByName.set(p.name, {
      name: p.name,
      team: p.team || existing?.team || '',
      hobbySets: (existing?.hobbySets ?? 0) + p.hobbySets,
      bdSets: (existing?.bdSets ?? 0) + p.bdSets,
      isRookie: p.isRookie || (existing?.isRookie ?? false),
      hasBaseAppearance: playerHasBaseAppearance.get(p.name) === true,
      cardNumbers: Array.from(playerCardNumbers.get(p.name) ?? []),
    });
  }

  return Array.from(playersByName.values());
}

// Detect rows that are NOT real player entities and should be flagged
// `insert_only=true` (excluded from team filters + slot pricing).
//
// Two patterns covered:
//
// 1. Multi-player rows ("Skubal / Blanco / Valdez" — League Leaders,
//    dual autographs) — detected by a "/" in the name.
//
// 2. Card-subset codes — short SKU codes that crept into the players
//    table because a Topps XLSX/PDF listed subset rows with just the
//    code and no real player name. Cover three shapes:
//      · "B25-AL", "TC25-CS"   → letters + optional year + dash + letters
//      · "90A-KS"              → digits + letters + dash + letters
//      · "3D-37", "BCP-37"     → mixed/short + dash + digits
//    Generalized as: ≤5 uppercase-alphanumeric chars + dash + ≤6
//    uppercase-alphanumeric chars, no spaces. Safe regex — no real
//    player name fits the "all-caps, no spaces, single hyphen, short"
//    profile (real hyphenated names are mixed case and longer).
//
// Both server (import-checklist route) and client (parser roster
// filter) need this; centralized here so the rule stays in one place.
//
// Widened 2026-06-03 from {1,5}-{1,6} to {1,6}-{1,8}: real subsets ship
// 6-char prefixes (MLMDA2, HLAR2, TFAP2, …) and longer suffixes that the
// tighter bound let slip into the players table as fake "players".
// Prefix must be CAPS/digits; the suffix may be mixed case.
//
// \p{Lu} rather than A-Z because "B25-ÉP" (2025 Bowman's Best) slipped through
// the ASCII-only class as a fake player — accented capitals turn up whenever a
// PDF's character map is slightly off. The suffix is \p{L} rather than \p{Lu}
// because "TP-Td" (2025-26 Topps 3 Basketball) did the same with a lowercase
// tail, and it was live in a slot at $8.
//
// Requiring the PREFIX to be caps-only is what keeps real hyphenated names
// safe: "Amon-Ra", "Jean-Luc" and "Smith-Schuster" all have a lowercase letter
// before the hyphen, so none of them match.
const CARD_SUBSET_CODE_RE = /^[\p{Lu}\p{N}]{1,6}-[\p{L}\p{N}]{1,8}$/u;

export function isMultiPlayerName(name: string): boolean {
  if (name.includes('/')) return true;
  // "Joe Burrow & Ja'Marr Chase" — setchecklists.com joins dual-autograph
  // names with an ampersand where Beckett/Topps use a slash. Checked with
  // surrounding spaces so a legitimate "A&M"-style token cannot trip it.
  if (/\s&\s/.test(name)) return true;
  if (CARD_SUBSET_CODE_RE.test(name.trim())) return true;
  return false;
}

/**
 * Exported for the parser roster filter — same regex, but as a standalone
 * predicate so the parser doesn't pull in the slash check (that's a
 * different signal that the parser already handles via prompt rules).
 */
export function isCardSubsetCode(name: string): boolean {
  return CARD_SUBSET_CODE_RE.test(name.trim());
}

/**
 * Broad "is this a real player name?" test for surfaces that list raw rows
 * from the players table (e.g. the /admin/players directory). A real name
 * always carries a space (first + last) OR a lowercase letter (mononyms like
 * "Ichiro"). Card codes and stray card numbers — "90CAS-DO", "MLMDA2-X",
 * "221", "B25-ÉP" — have neither, so this catches dash codes, pure-numeric
 * names, and accented codes the CARD_SUBSET_CODE_RE (ASCII-only) misses.
 * Intentionally inclusive: when in doubt, keep the row.
 */
export function looksLikeRealPlayerName(name: string): boolean {
  const n = (name ?? '').trim();
  if (!n) return false;
  return /\s/.test(n) || /[a-z]/.test(n);
}

/**
 * Strip a leading card-number prefix the parser sometimes glues onto a player
 * name, so the row dedupes against the clean entry:
 *   "1 Jacob Wilson"   → "Jacob Wilson"   (merges with the real player)
 *   "12. Roki Sasaki"  → "Roki Sasaki"
 *   "1990 TOPPS …"     → "TOPPS …"        (then rejected by isNonPlayerName)
 * Also drops trademark symbols. Conservative: only a PURE leading number +
 * separator is stripped — codes like "US300 Player" or "SM-AB" are untouched.
 */
export function normalizePlayerName(name: string): string {
  return repairShoutedCaps(
    (name ?? '')
      .replace(/[®™]/g, '')
      // Fold smart punctuation to ASCII. A curly apostrophe is invisible next
      // to a straight one and `UNIQUE(name, sport_id)` treats them as two
      // different players: setchecklists.com ships both "Dont'e Thornton Jr."
      // and "Dont\u2019e Thornton Jr." in the same file, which would import as
      // two rows. Curly double quotes get the same treatment ("Raheim
      // \u201cRocket\u201d Sanders").
      .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
      .replace(/[\u201C\u201D\u2033]/g, '"')
      .replace(/^\s*\d+[\s.\-]+/, '')
      .trim(),
  );
}

/**
 * Repair a PDF caps artifact: "DeMAR DeROZAN" → "DeMar DeRozan",
 * "Kiyomi McMILLER" → "Kiyomi McMiller".
 *
 * Some checklist PDFs emit part of a name in caps, which produced DUPLICATE
 * player rows alongside the correctly-cased ones (2026-11-29 cleanup — the
 * corrupted row held all the CardHedger-bound variants while the clean row sat
 * on an $4 fallback, so these are expensive, not cosmetic).
 *
 * Only touches a token that ALREADY contains a lowercase letter, and only a run
 * of 3+ consecutive capitals inside it, keeping the run's first letter. That
 * guard is what makes it safe:
 *   · "TOPPS", "CJ", "A.J." — no lowercase, untouched (isNonPlayerName's job)
 *   · "DeRozan", "McDavid", "LeBron", "JaMarr" — longest caps run is 1, untouched
 *   · "DeMAR" → run "MAR" → "Mar" → "DeMar"
 */
function repairShoutedCaps(name: string): string {
  if (!/[a-z]/.test(name)) return name; // all-caps strings are not ours to fix
  // A card-subset code must survive repair UNTOUCHED. "90CAS-Do" carries a
  // lowercase letter, so it reaches the mixed-case repair, which rewrites it
  // to "90Cas-Do" -- and CARD_SUBSET_CODE_RE requires a caps-only prefix, so
  // the repaired form no longer matches and the code leaks in as a player.
  // Repair runs before isNonPlayerName, so this is the only thing between a
  // mangled code and the roster.
  //
  // Checked against the WHOLE name rather than per token, because a real
  // compound surname matches the same shape in isolation: guarding inside
  // repairToken left "Jaxon SMITH-NJIGBA" shouted, since the token
  // "SMITH-NJIGBA" looks exactly like a code. A code is always a lone token.
  if (CARD_SUBSET_CODE_RE.test(name.trim())) return name;
  return name.split(' ').map(repairToken).join(' ');
}

/** Caps-prefix surnames whose internal capital is NOT recoverable from an
 *  all-caps token: "MCDAVID" could be McDavid or Mcdavid, and guessing wrong
 *  just trades one duplicate for another. Left alone for the duplicate report. */
const AMBIGUOUS_CAPS_PREFIX = /^(MC|MAC|DE|DA|LA|LE|VAN|VON)/;

function repairToken(token: string): string {
  // Mixed case — a 3+ caps run is recoverable ONLY when it starts after the
  // first character, because then the token's own leading capital tells us
  // where the word begins: "DeMAR" -> "DeMar", "McMILLER" -> "McMiller".
  //
  // A run anchored at index 0 is NOT recoverable and must be left alone. In
  // "LAVine" the real casing is "LaVine" (a capital V mid-token), and
  // lowercasing the run yields "Lavine" — which is a DIFFERENT wrong
  // spelling, not a repair. Zach LaVine already has three rows in `players`
  // (`Zach LaVine`, `Zach Lavine`, `Zach LAVine`), so getting this wrong
  // consolidates the corrupted row onto the wrong twin and strands the
  // correct one. Same shape would fork "LAMelo Ball" into "Lamelo Ball".
  //
  // The (?<=.) lookbehind is the whole fix: a run must be preceded by at
  // least one character to be touched.
  //
  // Also skip roman numerals anywhere in the token. Space-splitting means a
  // slash-joined row like "Golden Tate III/Golden Tate III" arrives as the
  // single token "III/Golden", which contains a lowercase letter and so
  // reaches this branch; without the guard "III" becomes "Iii".
  if (/[a-z]/.test(token)) {
    return token.replace(/(?<=.)\p{Lu}{3,}/gu, (run, offset: number) => {
      // Don't touch a roman-numeral suffix that happens to sit mid-token.
      const before = token[offset - 1];
      if (/^[IVXL]+$/.test(run) && (before === ' ' || before === '/' || before === '-')) return run;
      return run[0] + run.slice(1).toLowerCase();
    });
  }
  // Fully shouted token. Only safe when there's no hidden internal capital to
  // reconstruct, and only past 3 letters so "II", "JR.", "III" survive.
  const letters = token.replace(/[^\p{L}]/gu, '');
  if (letters.length < 4) return token;
  if (/^[IVXL]+$/.test(letters)) return token;          // roman numeral suffix
  if (AMBIGUOUS_CAPS_PREFIX.test(letters)) return token;
  // Re-capitalize after a hyphen or apostrophe. Lowercasing everything past
  // index 0 destroys the second element of a compound name and forks a NEW
  // duplicate identity rather than consolidating one: "SMITH-NJIGBA" became
  // "Smith-njigba" and "JA'MARR" became "Ja'marr".
  return token
    .toLowerCase()
    .replace(/(^|[-'\u2019])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

/**
 * True when a name contains a character no real player name carries — the
 * residue of a bad PDF glyph. "Kale! Mullings" (should be "Kalel Mullings")
 * and "Masyn Winn, St. Louis Cardinals41 Alec Burleson" both trip this.
 *
 * Deliberately NOT wired into isNonPlayerName: these are real people with a
 * mangled name, and skipping them at import would silently drop their cards.
 * It is a flag for review — see scripts/find-duplicate-players.ts, which pairs
 * it with an edit-distance check against the existing roster.
 *
 * Allowed: letters (incl. accented), space, period, apostrophe (both forms),
 * hyphen, and "/" for the legitimate multi-player subset rows.
 */
export function hasSuspiciousNameChars(name: string): boolean {
  const n = (name ?? '').trim();
  if (!n) return false;
  if (/[^\p{L}\s.'’\-/]/u.test(n)) return true;
  // A HOMOGLYPH is a letter, so the class above waves it through. We held
  // three rows for one player — "Egor Demin" (plain e), "Egor D\u00EBmin" (Latin
  // \u00EB) and "Egor D\u0451min" (CYRILLIC \u0451) — and the third is invisible both to
  // the eye and to accent folding, because stripping its combining mark leaves
  // Cyrillic \u0435, which an [A-Za-z] filter then deletes entirely rather than
  // reducing to "e". So it never collided with the other two.
  //
  // Any Cyrillic or Greek letter inside an otherwise-Latin roster name is a
  // transliteration artifact, never a real spelling. Flag for review rather
  // than reject: these are real people whose cards must still import.
  if (/[\u0400-\u04FF\u0370-\u03FF]/u.test(n)) return true;
  return false;
}

/**
 * True when a parsed "player" is not a real person and should be SKIPPED at
 * import (not created as a quarantined `insert_only` row). Covers the junk that
 * the new /admin/players directory surfaced:
 *   · section / description headers — "BASEBALL STARS AUTOGRAPHS",
 *     "HEAVY LUMBER AUTOGRAPH RELICS" (all-caps, multi-word)
 *   · stray card numbers — "221"
 *   · card-subset codes — "90CAS-DO", "MLMDA2-X" (isCardSubsetCode)
 *
 * NOT rejected: multi-player slash rows ("Skubal / Blanco / Valdez") — those
 * are legit subset cards the caller keeps as insert_only; and single all-caps
 * tokens (possible initialisms / mononyms). Run on a NORMALIZED name so the
 * year prefix on "1990 TOPPS …" doesn't dodge the all-caps test.
 */
export function isNonPlayerName(name: string): boolean {
  const n = (name ?? '').trim();
  if (!n) return true;
  if (/^\d+$/.test(n)) return true;       // pure card number
  if (isCardSubsetCode(n)) return true;   // dash code (90CAS-DO, MLMDA2-X)
  // All-caps, multi-word descriptor / section header.
  if (/\s/.test(n) && /[A-Z]/.test(n) && n === n.toUpperCase()) return true;
  // Placeholders. A checklist published before the roster is final carries
  // these literally — setchecklists.com ships a row named "TBA" — and without
  // this they import as a player and rent a slot.
  if (/^(TBA|TBD|N\/A|NA|\?+|UNKNOWN|UNANNOUNCED)$/i.test(n)) return true;
  return false;
}
