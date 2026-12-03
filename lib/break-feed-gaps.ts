// Group unmatched break-feed rows into the ranked coverage-gap list.
//
// Extracted from app/admin/break-feed/page.tsx so the page and the nightly
// probe cron agree on WHICH phrases exist, by construction rather than by two
// copies staying in sync. They key the probe cache on `phraseKey`, so a
// divergence would not throw — it would quietly render "not probed yet" for
// rows that actually have a probe, which is the failure mode this file exists
// to make impossible.

import { productPhrase, phraseNamesProduct } from './break-feed-match';

export interface GapSourceRow {
  title: string;
  sport: string | null;
  price: number | null;
  spots_available: number | null;
  match_reason: string | null;
  matched_product_id: string | null;
}

export interface RankedGap<T extends GapSourceRow = GapSourceRow> {
  /** Display phrase, cased as the break title had it. */
  phrase: string;
  /** Lowercased phrase — the join key for break_feed_gap_probes. */
  phraseKey: string;
  count: number;
  askDollars: number;
  pricedListings: number;
  reason: string;
  sport: string | null;
  examples: T[];
}

export interface GroupedGaps<T extends GapSourceRow = GapSourceRow> {
  ranked: RankedGap<T>[];
  /** Titles that name no product ("EW NFL MONDAY") — counted, never ranked. */
  unnamedShows: number;
}

/** Lowercase is the whole normalization. Kept in one place so page and cron
 *  cannot drift on it. */
export function gapPhraseKey(phrase: string): string {
  return phrase.toLowerCase();
}

/**
 * Rank the gap by the DOLLARS on offer, not the number of listings.
 *
 * Counting breaks treats five $40 spots as bigger than three $900 Gilded
 * breaks, which is backwards for an onboarding queue — the question is how
 * much market we can't price, and that is `price × spots_available`. Listing
 * count is still carried, because "three different breakers are running this"
 * is a different and also useful signal from "one expensive break"; it just
 * doesn't decide the order.
 *
 * Live-platform rows contribute 0 ask dollars by construction (no price is
 * published before a show starts), so they fall to the bottom on value and are
 * ordered by listing count among themselves via the tiebreak.
 */
export function groupGaps<T extends GapSourceRow>(gaps: T[]): GroupedGaps<T> {
  const groups = new Map<string, RankedGap<T>>();
  let unnamedShows = 0;

  for (const row of gaps) {
    const phrase = productPhrase(row.title);
    if (!phrase) continue;
    // Recurring show brands ("EW NFL MONDAY", "CHARACTER BREAKS ON FANATICS")
    // are timeslots, not products. Counted, but kept out of the ranking so
    // they cannot outrank an actual roster decision.
    if (!phraseNamesProduct(phrase)) {
      unnamedShows++;
      continue;
    }

    // `spots_available` is what's LEFT, not the original spot count, so this
    // measures unsold market rather than the break's full value — the right
    // quantity for "what are we failing to price right now". A priced row with
    // 0 spots left contributes nothing, and that is correct: it already sold.
    const askDollars =
      row.price !== null && row.spots_available !== null
        ? Number(row.price) * row.spots_available
        : 0;
    const isPriced = row.price !== null;

    const key = gapPhraseKey(phrase);
    const existing = groups.get(key);
    if (existing) {
      existing.count++;
      existing.askDollars += askDollars;
      if (isPriced) existing.pricedListings++;
      if (existing.examples.length < 3) existing.examples.push(row);
    } else {
      groups.set(key, {
        phrase,
        phraseKey: key,
        count: 1,
        askDollars,
        pricedListings: isPriced ? 1 : 0,
        reason: row.match_reason ?? '',
        sport: row.sport,
        examples: [row],
      });
    }
  }

  const ranked = [...groups.values()].sort(
    (a, b) =>
      b.askDollars - a.askDollars ||
      b.count - a.count ||
      a.phrase.localeCompare(b.phrase)
  );

  return { ranked, unnamedShows };
}
