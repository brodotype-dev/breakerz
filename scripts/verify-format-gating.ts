/**
 * Format gating: every format a surface OFFERS must conserve its money.
 *
 * The invariant is simple and was silently false for seven months: the cash a
 * configured break spends on cases has to equal the fair value the engine
 * produces from it. `computeSlotPricing` allocates each format's break cost
 * across that format's pool; when a pool has zero total weight it allocates
 * nothing, and the money does not move elsewhere — it stops existing.
 * `runBreakAnalysis` sums slot costs into `fairValue`, so the ask covers cases
 * the model has forgotten, and the verdict skews PASS.
 *
 * Run: npm run verify:formats
 */
import {
  computeSlotPricing,
  computeTeamSlotPricing,
  poolMembership,
  priceableFormats,
  unallocatedBreakCost,
} from '../lib/engine';
import type { PlayerWithPricing, BreakConfig, BreakFormat } from '../lib/types';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
};

const mk = (
  name: string,
  team: string,
  ev: number,
  over: Partial<PlayerWithPricing> = {},
): PlayerWithPricing => ({
  id: name, player_product_id: name, product_id: 'p', player_id: name,
  hobby_sets: 1, bd_only_sets: 0,
  buzz_score: 0, breakerz_score: 0, insert_only: false,
  evLow: ev * 0.35, evMid: ev, evHigh: ev * 2.5, hobbyEVPerBox: ev,
  player: { id: name, name, team, is_icon: false },
  ...over,
} as unknown as PlayerWithPricing);

const roster = [
  mk('A', 'Dodgers', 100),
  mk('B', 'Dodgers', 60),
  mk('C', 'Rockies', 20),
];

const COSTS = { hobbyCaseCost: 1000, bdCaseCost: 800, jumboCaseCost: 1200 };
const cfg = (h: number, b: number, j: number): BreakConfig =>
  ({ ...COSTS, hobbyCases: h, bdCases: b, jumboCases: j }) as BreakConfig;

const fairValueOf = (players: PlayerWithPricing[], config: BreakConfig) =>
  computeTeamSlotPricing(computeSlotPricing(players, config), config)
    .reduce((s, t) => s + t.totalCost, 0);

const spendOf = (c: BreakConfig) =>
  c.hobbyCases * c.hobbyCaseCost + c.bdCases * c.bdCaseCost + c.jumboCases * c.jumboCaseCost;

console.log('\nPool membership on a roster of 3 priced players');
const pool = poolMembership(roster);
check('hobby pool has members', pool.hobby === 3, `${pool.hobby}`);
check('bd pool has members (ungated in the engine)', pool.bd === 3, `${pool.bd}`);
check('jumbo pool is empty (no player_products.jumbo_sets column)', pool.jumbo === 0, `${pool.jumbo}`);

console.log('\npriceableFormats drops a format with a cost but no pool');
const offered = priceableFormats({
  hasCaseCost: () => true,            // product charges for all three
  poolHasMembers: f => pool[f] > 0,
});
check('hobby offered', offered.includes('hobby'));
check('bd offered', offered.includes('bd'));
check('jumbo NOT offered', !offered.includes('jumbo'), offered.join(', '));

console.log('\nConservation: every OFFERED format returns the money it spends');
for (const [label, config] of [
  ['1 hobby', cfg(1, 0, 0)],
  ['1 bd', cfg(0, 1, 0)],
  ['1 hobby + 1 bd', cfg(1, 1, 0)],
  ['10 hobby + 5 bd', cfg(10, 5, 0)],
] as [string, BreakConfig][]) {
  const spend = spendOf(config);
  const fv = fairValueOf(roster, config);
  check(`${label} conserves`, Math.abs(spend - fv) < 0.01, `spent ${spend.toFixed(2)}, valued ${fv.toFixed(2)}`);
}

console.log('\nAn UNOFFERED format is exactly the money that would vanish');
for (const [label, config, expected] of [
  ['2 jumbo only', cfg(0, 0, 2), 2400],
  ['1 hobby + 2 jumbo', cfg(1, 0, 2), 2400],
] as [string, BreakConfig, number][]) {
  const spend = spendOf(config);
  const fv = fairValueOf(roster, config);
  const dead = unallocatedBreakCost(roster, config);
  check(`${label}: unallocatedBreakCost reports it`, Math.abs(dead.total - expected) < 0.01, `${dead.total.toFixed(2)}`);
  check(`${label}: and that is precisely what is lost`, Math.abs((spend - fv) - dead.total) < 0.01,
    `spent ${spend.toFixed(2)}, valued ${fv.toFixed(2)}`);
}

console.log('\nThe gate is data-derived, so it self-heals when jumbo counts land');
const withJumbo = roster.map(p => ({ ...p, jumbo_sets: 1 }) as PlayerWithPricing);
const healedPool = poolMembership(withJumbo);
const healed = priceableFormats({ hasCaseCost: () => true, poolHasMembers: (f: BreakFormat) => healedPool[f] > 0 });
check('jumbo offered once its pool has members', healed.includes('jumbo'), healed.join(', '));
const jc = cfg(1, 0, 2);
check('and it then conserves too',
  Math.abs(spendOf(jc) - fairValueOf(withJumbo, jc)) < 0.01,
  `spent ${spendOf(jc).toFixed(2)}, valued ${fairValueOf(withJumbo, jc).toFixed(2)}`);

console.log(failures === 0 ? '\nAll format-gating invariants hold.\n' : `\n${failures} FAILED\n`);
process.exit(failures === 0 ? 0 : 1);
