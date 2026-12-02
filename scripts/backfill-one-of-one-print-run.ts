/**
 * Backfill print_run for 1/1 parallels, and clear the print_run=0 parse artifact.
 *
 *   npx tsx scripts/backfill-one-of-one-print-run.ts            # dry run
 *   npx tsx scripts/backfill-one-of-one-print-run.ts --write    # apply
 *
 * Dry by default. The write gate is checked INSIDE this script, immediately
 * before each update, not supplied by the caller — a dry run that depends on the
 * invoker stubbing the client is not a dry run.
 *
 * ## What it does, and why each half matters
 *
 * A. 1/1 parallels NULL -> 1.  `lib/pricing-refresh.ts` drops `print_run <= 1`
 *    from a player's sets-weighted EV (added 2026-04-29 for the Austin Reaves
 *    bug). Topps and Bowman publish print run in no parsed column, so every
 *    SuperFractor and Padparadscha is NULL and the filter has never excluded
 *    one. Measured 2026-12-02: 2,019 players on 9 active products carry an
 *    inflated EV, +7% to +48% by product, worst +2,612%.
 *
 * B. print_run 0 -> NULL.  CardHedger's catalog for 2026 Topps Chrome Baseball
 *    carries the literal variant "FrozenFractor -5/0"; the "/N" parser stored 0,
 *    and `print_run <= 1` reads 0 as a 1/1, so 178 real parallels (avg EV $175)
 *    are being DROPPED from the aggregate on a live product. This half moves
 *    prices UP, the other half moves them DOWN, and both are corrections.
 *
 * Nothing here is inferred per-row: A uses the family-wide names in
 * lib/card-knowledge/print-run.ts, B only ever writes NULL. The true print run
 * of "FrozenFractor -5" is NOT recoverable from that string, so this does not
 * guess 5.
 *
 * ## Order of operations
 *
 * Run AFTER deploying the code change, so the nightly crons and any import or
 * hydrate write the new values too. Otherwise a re-hydrate re-creates the NULLs
 * from undeployed code — the same trap that re-created 201 inverted EV legs on
 * 2026-11-30 (see CHANGELOG).
 *
 * Then run `npx tsx scripts/verify-data-invariants.ts` and refresh pricing on
 * the affected products; `pricing_cache` is not rewritten by this script, so no
 * consumer price moves until the next refresh.
 */
import fs from 'node:fs';
import path from 'node:path';

// lib/supabase builds its client at MODULE scope, so .env.local must load BEFORE
// those modules are imported. A static import hoists above this call and fails
// with "supabaseUrl is required". Hence dynamic imports inside main().
function loadEnvLocal(): void {
  // In a worktree .env.local routinely has a BLANK SUPABASE_SERVICE_ROLE_KEY
  // (gotcha #9 -- env-key sprawl), so fall back to the main checkout.
  const candidates = [
    path.join(process.cwd(), '.env.local'),
    path.join(process.cwd(), '../../../.env.local'),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (!m) continue;
      const [, key, raw] = m;
      const val = raw.trim().replace(/^(['"])(.*)\1$/, '$2');
      if (!val) continue;
      if ((process.env[key] ?? '').trim()) continue;
      process.env[key] = val;
    }
  }
}

const CHUNK = 200; // gotcha #11 -- Kong rejects a URL over ~8KB; 200 UUIDs is the ceiling.

async function main() {
  const WRITE = process.argv.includes('--write');

  loadEnvLocal();
  if (!(process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()) {
    console.error('SUPABASE_SERVICE_ROLE_KEY is missing or blank.');
    console.error('Run `vercel env pull .env.local` in the MAIN checkout, then retry.');
    process.exit(1);
  }

  const { supabaseAdmin } = await import('../lib/supabase');
  const { isOneOfOneVariant } = await import('../lib/card-knowledge/print-run');

  console.log(WRITE ? '*** WRITE MODE ***' : 'dry run -- nothing will be written\n');

  // ── Gather. Page with a stable .order() (gotcha #14): an unordered .range()
  // loop drifts across page boundaries, duping some rows and silently skipping
  // others. That cost us ~1,000 duped and ~1,000 missing cards on 2026-06-08.
  type Row = { id: string; variant_name: string; print_run: number | null };
  const all: Row[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .from('player_product_variants')
      .select('id, variant_name, print_run')
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`read failed at offset ${from}: ${error.message}`);
    if (!data || data.length === 0) break;
    all.push(...(data as Row[]));
    if (data.length < PAGE) break;
  }
  console.log(`scanned ${all.length.toLocaleString()} variants`);

  const toOne = all.filter(r => r.print_run == null && isOneOfOneVariant(r.variant_name));
  const toNull = all.filter(r => r.print_run != null && r.print_run <= 0);

  // Report by variant name so a surprise entry is visible BEFORE any write.
  const byName = (rows: Row[]) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.variant_name, (m.get(r.variant_name) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };

  console.log(`\nA. 1/1 parallels NULL -> 1 : ${toOne.length.toLocaleString()} rows`);
  for (const [n, c] of byName(toOne)) console.log(`     ${String(c).padStart(6)}  ${n}`);

  console.log(`\nB. print_run <= 0 -> NULL  : ${toNull.length.toLocaleString()} rows`);
  for (const [n, c] of byName(toNull)) console.log(`     ${String(c).padStart(6)}  ${n}`);

  // A sanity gate. These numbers were measured on 2026-12-02; a wild departure
  // means the variant vocabulary moved and the regex list needs re-reading
  // before this writes anything.
  if (toOne.length > 20000) {
    console.error(`\nREFUSING: ${toOne.length} rows is far more than the 7,154 measured.`);
    console.error('Re-read ONE_OF_ONE_PARALLELS before writing -- a widened regex moves real money.');
    process.exit(1);
  }

  if (!WRITE) {
    console.log('\ndry run complete -- re-run with --write to apply');
    return;
  }

  let done = 0;
  for (const [rows, value] of [[toOne, 1], [toNull, null]] as const) {
    for (let i = 0; i < rows.length; i += CHUNK) {
      const ids = rows.slice(i, i + CHUNK).map(r => r.id);
      const { error } = await supabaseAdmin
        .from('player_product_variants')
        .update({ print_run: value })
        .in('id', ids);
      if (error) throw new Error(`update failed: ${error.message}`);
      done += ids.length;
      process.stdout.write(`\r  updated ${done.toLocaleString()} / ${(toOne.length + toNull.length).toLocaleString()}`);
    }
  }
  console.log('\n\ndone.');
  console.log('Next: npx tsx scripts/verify-data-invariants.ts, then refresh pricing');
  console.log('on the affected products -- pricing_cache is untouched until then.');
}

main().catch(err => { console.error(err); process.exit(1); });
