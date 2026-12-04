/**
 * Team logo URL resolution.
 *
 * Breakers sometimes bundle multiple teams into one slot ("Pirates/White Sox").
 * `getTeamLogos` splits on `/` and returns one logo per team. If a label
 * doesn't map to a known team (e.g. "National League", a non-MLB team like
 * "Yomiuri Giants"), the entry is dropped — callers fall back to the raw
 * text label so nothing renders blank.
 *
 * URL pattern: ESPN's CDN serves pro logos keyed by lowercase 3-letter
 * abbreviation (`/teamlogos/nba/500/lal.png`) but college logos keyed by a
 * numeric ESPN team id (`/teamlogos/ncaa/500/150.png` = Duke), so the two
 * cannot share one map value. Hence NCAA_ID holds numbers, and the URL is
 * built per source rather than from one template. Both patterns are the ones
 * ESPN's own team API reports in each team's `logos[0].href`.
 *
 * We use plain <img> tags (not next/image) so we don't have to whitelist
 * espncdn.com in next.config.
 */

const MLB_ABBREV: Record<string, string> = {
  'arizona diamondbacks': 'ari',
  'atlanta braves': 'atl',
  'baltimore orioles': 'bal',
  'boston red sox': 'bos',
  'chicago cubs': 'chc',
  'chicago white sox': 'chw',
  'cincinnati reds': 'cin',
  'cleveland guardians': 'cle',
  'colorado rockies': 'col',
  'detroit tigers': 'det',
  'houston astros': 'hou',
  'kansas city royals': 'kc',
  'los angeles angels': 'laa',
  'los angeles dodgers': 'lad',
  'miami marlins': 'mia',
  'milwaukee brewers': 'mil',
  'minnesota twins': 'min',
  'new york mets': 'nym',
  'new york yankees': 'nyy',
  'oakland athletics': 'oak',
  'athletics': 'oak',
  'philadelphia phillies': 'phi',
  'pittsburgh pirates': 'pit',
  'san diego padres': 'sd',
  'san francisco giants': 'sf',
  'seattle mariners': 'sea',
  'st. louis cardinals': 'stl',
  'st louis cardinals': 'stl',
  'tampa bay rays': 'tb',
  'texas rangers': 'tex',
  'toronto blue jays': 'tor',
  'washington nationals': 'wsh',
};

const NBA_ABBREV: Record<string, string> = {
  'atlanta hawks': 'atl',
  'boston celtics': 'bos',
  'brooklyn nets': 'bkn',
  'charlotte hornets': 'cha',
  'chicago bulls': 'chi',
  'cleveland cavaliers': 'cle',
  'dallas mavericks': 'dal',
  'denver nuggets': 'den',
  'detroit pistons': 'det',
  'golden state warriors': 'gs',
  'houston rockets': 'hou',
  'indiana pacers': 'ind',
  'los angeles clippers': 'lac',
  'la clippers': 'lac',
  'los angeles lakers': 'lal',
  'memphis grizzlies': 'mem',
  'miami heat': 'mia',
  'milwaukee bucks': 'mil',
  'minnesota timberwolves': 'min',
  'new orleans pelicans': 'no',
  'new york knicks': 'ny',
  'oklahoma city thunder': 'okc',
  'orlando magic': 'orl',
  'philadelphia 76ers': 'phi',
  'phoenix suns': 'phx',
  'portland trail blazers': 'por',
  'sacramento kings': 'sac',
  'san antonio spurs': 'sa',
  'toronto raptors': 'tor',
  'utah jazz': 'utah',
  'washington wizards': 'wsh',
};

const NFL_ABBREV: Record<string, string> = {
  'arizona cardinals': 'ari',
  'atlanta falcons': 'atl',
  'baltimore ravens': 'bal',
  'buffalo bills': 'buf',
  'carolina panthers': 'car',
  'chicago bears': 'chi',
  'cincinnati bengals': 'cin',
  'cleveland browns': 'cle',
  'dallas cowboys': 'dal',
  'denver broncos': 'den',
  'detroit lions': 'det',
  'green bay packers': 'gb',
  'houston texans': 'hou',
  'indianapolis colts': 'ind',
  'jacksonville jaguars': 'jax',
  'kansas city chiefs': 'kc',
  'las vegas raiders': 'lv',
  'los angeles chargers': 'lac',
  'los angeles rams': 'lar',
  'miami dolphins': 'mia',
  'minnesota vikings': 'min',
  'new england patriots': 'ne',
  'new orleans saints': 'no',
  'new york giants': 'nyg',
  'new york jets': 'nyj',
  'philadelphia eagles': 'phi',
  'pittsburgh steelers': 'pit',
  'san francisco 49ers': 'sf',
  'seattle seahawks': 'sea',
  'tampa bay buccaneers': 'tb',
  'tennessee titans': 'ten',
  'washington commanders': 'wsh',
};

/**
 * College basketball programs, keyed to ESPN's numeric team id.
 *
 * Only the programs that appear on our active basketball checklists are here —
 * ESPN carries 365 and most will never show up in a break. Keys are the labels
 * breakers and checklists actually use, lowercased, which is why the same
 * program can appear under several spellings ("unc" and "north carolina").
 * Following MLB_ABBREV's `st. louis cardinals` / `st louis cardinals` pattern,
 * punctuation and verbose variants are spelled out as separate keys rather than
 * normalized away, so the lookup stays one map read with no parsing.
 *
 * Every id was read from ESPN's own team API (`location` / `shortDisplayName`
 * matched our label exactly) and every URL below was fetched: 53/53 returned
 * 200 image/png. The colloquial labels that look ambiguous to us are not
 * ambiguous to ESPN, which uses the same shorthand we do: `Miami` is the
 * Hurricanes (Miami of Ohio is "Miami (OH)"), `Washington` the Huskies
 * (Washington State is its own entry), `Indiana` the Hoosiers, `California`
 * the Golden Bears.
 */
const NCAA_ID: Record<string, number> = {
  'alabama': 333,
  'arizona': 12,
  'auburn': 2,
  'baylor': 239,
  'boston college': 103,
  'byu': 252,
  'california': 25,
  'cincinnati': 2132,
  'creighton': 156,
  'duke': 150,
  'florida': 57,
  'georgia': 61,
  'gonzaga': 2250,
  'houston': 248,
  'indiana': 84,
  'iowa': 2294,
  'kansas': 2305,
  'kentucky': 96,
  'louisville': 97,
  'lsu': 99,
  'maine': 311,
  'marquette': 269,
  'maryland': 120,
  'miami': 2390,
  'michigan': 130,
  'michigan state': 127,
  'nc state': 152,
  'north carolina state': 152,
  'northwestern': 77,
  'notre dame': 87,
  'ole miss': 145,
  'oklahoma': 201,
  'the university of oklahoma': 201,
  'oregon': 2483,
  'penn state': 213,
  'providence': 2507,
  'purdue': 2509,
  'smu': 2567,
  'st. bonaventure': 179,
  'st bonaventure': 179,
  "st. john's": 2599,
  "st john's": 2599,
  'south carolina': 2579,
  'university of south carolina': 2579,
  'stanford': 24,
  'syracuse': 183,
  'tennessee': 2633,
  'texas': 251,
  'texas tech': 2641,
  'ucla': 26,
  'uconn': 41,
  'unc': 153,
  'north carolina': 153,
  'usc': 30,
  'vanderbilt': 238,
  'villanova': 222,
  'wake forest': 154,
  'washington': 264,
  'wisconsin': 275,
};

type ProLeague = 'mlb' | 'nba' | 'nfl';

type LogoSource =
  | { kind: 'pro'; league: ProLeague; map: Record<string, string> }
  | { kind: 'ncaa'; map: Record<string, number> };

const PRO_SOURCE: Record<ProLeague, LogoSource> = {
  mlb: { kind: 'pro', league: 'mlb', map: MLB_ABBREV },
  nba: { kind: 'pro', league: 'nba', map: NBA_ABBREV },
  nfl: { kind: 'pro', league: 'nfl', map: NFL_ABBREV },
};

const NCAA_SOURCE: LogoSource = { kind: 'ncaa', map: NCAA_ID };

/**
 * Which maps to try, in order, for a sport.
 *
 * Basketball checklists mix pro and college teams in one roster — a 2026
 * Bowman Basketball break has Duke slots next to Lakers slots — so basketball
 * falls through to the college map. Baseball and football don't: of the 40
 * live football labels, all 40 are NFL, and college football would need a
 * separate id set, so adding it now would be unused code.
 */
function sourcesFor(sport: string | undefined): LogoSource[] {
  const s = (sport ?? '').toLowerCase();
  if (s === 'baseball') return [PRO_SOURCE.mlb];
  if (s === 'basketball') return [PRO_SOURCE.nba, NCAA_SOURCE];
  if (s === 'football') return [PRO_SOURCE.nfl];
  return [];
}

export interface TeamLogo {
  src: string;
  alt: string;
}

function logoSrc(source: LogoSource, key: string): string | null {
  if (source.kind === 'pro') {
    const abbrev = source.map[key];
    return abbrev ? `https://a.espncdn.com/i/teamlogos/${source.league}/500/${abbrev}.png` : null;
  }
  const id = source.map[key];
  return id ? `https://a.espncdn.com/i/teamlogos/ncaa/500/${id}.png` : null;
}

/**
 * Resolve one or more logos for a team label. Combined slots like
 * "Pirates/White Sox" return two logos. Unknown labels return [].
 */
export function getTeamLogos(label: string, sport: string | undefined): TeamLogo[] {
  const sources = sourcesFor(sport);
  if (sources.length === 0) return [];
  const parts = label.split('/').map(p => p.trim()).filter(Boolean);
  const logos: TeamLogo[] = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    for (const source of sources) {
      const src = logoSrc(source, key);
      if (src) {
        logos.push({ src, alt: part });
        break;
      }
    }
  }
  return logos;
}
