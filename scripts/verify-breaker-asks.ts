/**
 * Verify the breaker-asks ingest against a live storefront.
 *
 *   npx tsx scripts/verify-breaker-asks.ts
 *   npx tsx scripts/verify-breaker-asks.ts --base-url https://laytonsportscards.com --collection ''
 *   npx tsx scripts/verify-breaker-asks.ts --write        # real refresh (needs a live DB)
 *
 * The default path is READ-ONLY and needs no database. That is deliberate: the
 * fetch -> classify -> break-detection half is the part most likely to break
 * when a shop changes its theme, and it should be testable without Supabase
 * credentials — especially since a worktree's .env.local routinely points
 * somewhere dead (CLAUDE.md gotcha #9; ours currently points at a staging
 * project whose host no longer resolves).
 *
 * Only `--write` touches the database, and the flag is read INSIDE this script
 * and gates the writing call itself, rather than relying on a stubbed client
 * the module under test could bypass.
 */

import fs from 'fs';
import path from 'path';

const argv = process.argv.slice(2);
const WRITE = argv.includes('--write');

function arg(name: string, fallback: string | null = null): string | null {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = argv[i + 1];
  if (v === undefined) return fallback;
  return v === '' ? null : v;
}

const BASE_URL = arg('base-url', 'https://theballersbank.com') as string;
const COLLECTION = arg('collection', 'breaks');

/**
 * A team vocabulary for the offline checks. In production this comes from
 * `players.team` via loadResolutionIndex(); here it is inlined so the fetch
 * and classification path can be proven with no database at all.
 */
const TEAMS = new Set([
  'Arizona Diamondbacks', 'Athletics', 'Atlanta Braves', 'Baltimore Orioles',
  'Boston Red Sox', 'Chicago Cubs', 'Chicago White Sox', 'Cincinnati Reds',
  'Cleveland Guardians', 'Colorado Rockies', 'Detroit Tigers', 'Houston Astros',
  'Kansas City Royals', 'Los Angeles Angels', 'Los Angeles Dodgers',
  'Miami Marlins', 'Milwaukee Brewers', 'Minnesota Twins', 'New York Mets',
  'New York Yankees', 'Philadelphia Phillies', 'Pittsburgh Pirates',
  'San Diego Padres', 'San Francisco Giants', 'Seattle Mariners',
  'St. Louis Cardinals', 'Tampa Bay Rays', 'Texas Rangers',
  'Toronto Blue Jays', 'Washington Nationals',
  'Atlanta Hawks', 'Boston Celtics', 'Brooklyn Nets', 'Charlotte Hornets',
  'Chicago Bulls', 'Cleveland Cavaliers', 'Dallas Mavericks', 'Denver Nuggets',
  'Detroit Pistons', 'Golden State Warriors', 'Houston Rockets',
  'Indiana Pacers', 'Los Angeles Clippers', 'Los Angeles Lakers',
  'Memphis Grizzlies', 'Miami Heat', 'Milwaukee Bucks',
  'Minnesota Timberwolves', 'New Orleans Pelicans', 'New York Knicks',
  'Oklahoma City Thunder', 'Orlando Magic', 'Philadelphia 76ers',
  'Phoenix Suns', 'Portland Trail Blazers', 'Sacramento Kings',
  'San Antonio Spurs', 'Toronto Raptors', 'Utah Jazz', 'Washington Wizards',
]);

/**
 * `lib/supabase` builds its client at MODULE scope, so .env.local must be in
 * place before that module loads. A static import would hoist above this and
 * throw "supabaseUrl is required" before main() ran — the trap documented in
 * scripts/verify-data-invariants.ts. Hence the dynamic imports inside main().
 *
 * Parsed by hand because dotenv is not a dependency of this repo. Worktrees
 * routinely have no .env.local of their own, so the main checkout is tried as
 * a fallback: a worktree lives at <repo>/.claude/worktrees/<name>.
 */
function loadEnvLocal(): string | null {
  const cwd = process.cwd();
  for (const file of [
    path.join(cwd, '.env.local'),
    path.resolve(cwd, '..', '..', '..', '.env.local'),
  ]) {
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (!m || process.env[m[1]]) continue;
      process.env[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
    return file;
  }
  return null;
}

function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

async function main() {
  // Load env BEFORE importing lib/breaker-asks, because that module imports
  // lib/supabase, which constructs its client at module scope and throws
  // "supabaseUrl is required" if the vars are absent. Note it only needs the
  // vars to be PRESENT, not reachable — the offline path below never issues a
  // query, which is why it still works against a dead staging URL.
  const envFile = loadEnvLocal();

  const {
    fetchShopBreaks,
    classifySlot,
    looksLikeBreak,
    stripTeamPrefix,
    parseAskPrice,
    compositionFromTitle,
    configurationFromBreakTitle,
  } = await import('../lib/breaker-asks');

  console.log('--- offline checks (no database) ---');

  const teamList = [...TEAMS];
  const merchVariants = Array.from({ length: 20 }, (_, i) => ({
    title: ['S', 'M', 'L', 'XL', 'Black'][i % 5],
  }));

  const cases: Array<[string, unknown, unknown]> = [
    ['stripTeamPrefix("LAD - Shohei Ohtani")', stripTeamPrefix('LAD - Shohei Ohtani'), 'Shohei Ohtani'],
    ['classifySlot("Boston Red Sox")', classifySlot('Boston Red Sox', TEAMS), 'team'],
    ['classifySlot("LAD - Shohei Ohtani")', classifySlot('LAD - Shohei Ohtani', TEAMS), 'player'],
    // Catch-all, multi-entity and merch must never become an entity.
    ['classifySlot("All Other Players (anyone not listed)")', classifySlot('All Other Players (anyone not listed)', TEAMS), 'other'],
    ['classifySlot("NYY - Aaron Judge & All Others")', classifySlot('NYY - Aaron Judge & All Others', TEAMS), 'other'],
    ['classifySlot("Albert Pujols / Rogers Hornsby")', classifySlot('Albert Pujols / Rogers Hornsby', TEAMS), 'other'],
    ['classifySlot("XL") [merch]', classifySlot('XL', TEAMS), 'other'],
    ['classifySlot("Default Title") [merch]', classifySlot('Default Title', TEAMS), 'other'],
    // Break detection: a 30-team board is a break, a hoodie is not.
    ['looksLikeBreak(30 teams)', looksLikeBreak(teamList.slice(0, 30).map(t => ({ title: t })), TEAMS), true],
    ['looksLikeBreak(20 merch sizes)', looksLikeBreak(merchVariants, TEAMS), false],
    ['looksLikeBreak(4 teams) [too few]', looksLikeBreak(teamList.slice(0, 4).map(t => ({ title: t })), TEAMS), false],
    ['parseAskPrice("629.00")', parseAskPrice('629.00', 'probe'), 629],
    ['compositionFromTitle(Jumbo 6 Box Full Case PYT)', JSON.stringify(compositionFromTitle('2026 Topps Series 2 Baseball Jumbo 6 Box Full Case PYT')), '{"jumbo":1}'],
    ['compositionFromTitle(Hobby 12 Box Full Case)', JSON.stringify(compositionFromTitle('2026 Bowman Chrome Baseball Hobby 12 Box Full Case')), '{"hobby":1}'],
    ['configurationFromBreakTitle(Pick Your Player)', configurationFromBreakTitle('2026 Bowman Chrome Hobby Case Pick Your Player'), 'pyp'],
    ['configurationFromBreakTitle(Full Case PYT)', configurationFromBreakTitle('2026 Topps Series 2 Jumbo Full Case PYT'), 'pyt'],
  ];

  let failures = 0;
  for (const [label, got, want] of cases) {
    const ok = got === want;
    if (!ok) failures++;
    console.log(
      `  ${ok ? 'ok  ' : 'FAIL'} ${label} -> ${JSON.stringify(got)}` +
        (ok ? '' : ` (want ${JSON.stringify(want)})`)
    );
  }

  // A cents payload must be rejected, not silently divided by 100.
  try {
    parseAskPrice(62900, 'probe');
    failures++;
    console.log('  FAIL parseAskPrice(62900) should have thrown (cents payload)');
  } catch {
    console.log('  ok   parseAskPrice(62900) throws - cents payload rejected');
  }

  const where = COLLECTION ? `/collections/${COLLECTION}` : '(whole catalog)';
  console.log(`\n--- live fetch: ${BASE_URL} ${where} ---`);

  const breaks = await fetchShopBreaks(
    {
      id: 'probe',
      identifier: 'probe',
      baseUrl: BASE_URL,
      collectionHandle: COLLECTION,
      label: 'probe',
    },
    TEAMS
  );

  const live = breaks.filter(b => b.isLive);
  console.log(
    `  ${breaks.length} break-shaped products ` +
      `(${live.length} live, ${breaks.length - live.length} fully claimed)\n`
  );

  for (const brk of breaks.slice(0, 6)) {
    const prices = brk.slots.map(s => s.askPrice);
    if (prices.length === 0) continue;
    const byType = brk.slots.reduce<Record<string, number>>((acc, s) => {
      acc[s.slotType] = (acc[s.slotType] ?? 0) + 1;
      return acc;
    }, {});
    console.log(`  ${brk.title}`);
    console.log(
      `    ${brk.slots.length} slots · ${money(Math.min(...prices))}-${money(Math.max(...prices))}` +
        ` · board ${money(prices.reduce((a, b) => a + b, 0))}` +
        ` · ${brk.isLive ? 'live' : 'completed'} · types ${JSON.stringify(byType)}`
    );
    const top = [...brk.slots].sort((a, b) => b.askPrice - a.askPrice).slice(0, 2);
    for (const s of top) {
      const claimed = s.isAvailable === false ? '  (claimed)' : '';
      console.log(`      ${money(s.askPrice).padStart(10)}  ${s.slotLabel}${claimed}`);
    }
  }
  if (breaks.length > 6) console.log(`  ... and ${breaks.length - 6} more`);

  const all = breaks.flatMap(b => b.slots.map(s => s.askPrice));
  const implausible = all.filter(p => p < 1 || p > 20000);
  if (implausible.length > 0) {
    failures++;
    console.log(`\n  FAIL ${implausible.length} implausible prices: ${implausible.slice(0, 5).join(', ')}`);
  } else {
    console.log(`\n  ok   all ${all.length} prices within a plausible slot range`);
  }

  if (!WRITE) {
    console.log('\nRead-only. Nothing written. Re-run with --write to persist (needs a live DB).');
    process.exit(failures > 0 ? 1 : 0);
  }

  console.log(`\nenv: ${envFile ?? 'none found (relying on real environment)'}`);
  const present = (k: string) => (process.env[k] ?? '').trim().length > 0;
  const hasUrl = present('NEXT_PUBLIC_SUPABASE_URL') || present('SUPABASE_URL');
  if (!hasUrl || !present('SUPABASE_SERVICE_ROLE_KEY')) {
    console.error('Missing Supabase env - cannot --write.');
    process.exit(1);
  }

  const { refreshBreakerAsks } = await import('../lib/breaker-asks');
  console.log('--- writing (refreshBreakerAsks) ---');
  const summary = await refreshBreakerAsks();
  console.log(JSON.stringify(summary, null, 2));
  process.exit(summary.errors.length > 0 || failures > 0 ? 1 : 0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
