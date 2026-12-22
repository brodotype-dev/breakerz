import type { BreakFormat } from '@/lib/types';

export type FormatCases = Record<BreakFormat, number>;

/**
 * Case counts the log-a-break form starts from for a product.
 *
 * A mix carried over from an analysis wins, limited to formats the product
 * actually offers. Otherwise the first available format gets one case.
 */
export function startingCases(available: BreakFormat[], analyzed?: FormatCases): FormatCases {
  const cases: FormatCases = { hobby: 0, bd: 0, jumbo: 0 };
  if (analyzed) for (const f of available) cases[f] = analyzed[f];
  if (available.length > 0 && available.every(f => cases[f] === 0)) cases[available[0]] = 1;
  return cases;
}
