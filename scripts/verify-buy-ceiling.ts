/**
 * Two promises the consumer surfaces make that quietly stopped being true:
 *
 *  1. Paying our Max Pay is never a PASS, and a dollar more always is.
 *  2. "Log this break" opens the form on the mix that was analyzed.
 *
 * Run: npm run verify:buy-ceiling
 */
import { computeSignal, maxPayFor } from '../lib/engine';
import { getMarketMarkup } from '../lib/market-markup';
import { startingCases } from '../lib/break-form-cases';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
};

for (const lifecycle of ['pre_release', 'live', 'dormant'] as const) {
  const markup = getMarketMarkup(lifecycle);
  const bad: string[] = [];
  for (let model = 1; model <= 5000; model += 0.37) {
    const max = maxPayFor(model, markup);
    if (computeSignal(model * markup, max).signal === 'PASS') bad.push(`${model} at max`);
    if (computeSignal(model * markup, max + 1).signal !== 'PASS') bad.push(`${model} above max`);
  }
  check(`${lifecycle}: verdict flips to PASS exactly at Max Pay`, bad.length === 0, bad.slice(0, 3).join(', '));
}

const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const mix = { hobby: 10, bd: 0, jumbo: 0 };
check('analyzed mix survives once products load', eq(startingCases(['hobby', 'bd'], mix), mix));
check('mixed formats survive', eq(startingCases(['hobby', 'bd'], { hobby: 4, bd: 2, jumbo: 0 }), { hobby: 4, bd: 2, jumbo: 0 }));
check('no analysis: first format gets one case', eq(startingCases(['bd'], undefined), { hobby: 0, bd: 1, jumbo: 0 }));
check('a format the product lacks is dropped', eq(startingCases(['hobby'], { hobby: 0, bd: 3, jumbo: 0 }), { hobby: 1, bd: 0, jumbo: 0 }));
check('products still loading: nothing selected', eq(startingCases([], mix), { hobby: 0, bd: 0, jumbo: 0 }));

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
