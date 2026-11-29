/**
 * Assert BreakIQ's data invariants against the live database.
 *
 *   npx tsx scripts/verify-data-invariants.ts
 *   npx tsx scripts/verify-data-invariants.ts --json
 *
 * RUN AFTER ANY CHECKLIST IMPORT, VARIANT HYDRATE, RE-MATCH OR BULK DATA EDIT.
 *
 * Every defect found in the 2026-11-29 audit was silent — nothing failed,
 * nothing logged, a user just saw a wrong number. Each invariant here would
 * have caught one of them in seconds:
 *
 *   Stephen Curry served at EV Low $461,436 beside EV Mid $4,964  → ev_legs_ordered
 *   34,200 duplicate variants skewing a sets-weighted average     → no_duplicate_variants
 *   a "Houston Oilers" slot holding Warren Moon and $81 of EV     → no_defunct_franchise_in_slot
 *   Nikola Jokić counted twice in one product's slot roster       → no_colliding_player_names
 *   PYP silently dead on every product since launch               → active_products_have_autos
 *
 * ## Budgets are a ratchet, not a dismissal
 *
 * Each invariant carries the violation count accepted today. Over budget
 * fails the run; at or under passes but still prints as `debt`. That way the
 * script catches NEW breakage immediately without going permanently red
 * against known debt — and each budget is a number someone has to justify
 * when lowering it. **Lowering a budget after a fix is part of the fix.**
 *
 * The SQL lives in the `check_data_invariants()` Postgres function
 * (supabase/migrations/20261129180000_data_invariants_check.sql) rather than
 * here, so it is one definition shared by this script, the SQL editor and any
 * future cron — and so adding it required no generic SQL-executor RPC, which
 * would have been an arbitrary-query surface even service-role-only.
 */
import { supabaseAdmin } from '../lib/supabase';

interface InvariantRow {
  invariant: string;
  violations: number;
  budget: number;
  note: string | null;
}

async function main() {
  const asJson = process.argv.includes('--json');

  const { data, error } = await supabaseAdmin.rpc('check_data_invariants');
  if (error) {
    console.error('Could not run check_data_invariants():', error.message);
    console.error('If this is a "function not found", the migration may not be applied,');
    console.error("or PostgREST's schema cache is stale — run: notify pgrst, 'reload schema';");
    process.exit(2);
  }

  const rows = ((data ?? []) as InvariantRow[]).map(r => ({
    ...r,
    violations: Number(r.violations),
    budget: Number(r.budget),
    over: Number(r.violations) > Number(r.budget),
  }));

  if (asJson) {
    console.log(JSON.stringify(rows, null, 2));
  } else {
    rows
      .sort((a, b) => Number(b.over) - Number(a.over) || b.violations - a.violations)
      .forEach(r => {
        const mark = r.over ? 'FAIL' : r.violations > 0 ? 'debt' : ' ok ';
        console.log(
          `[${mark}] ${r.invariant.padEnd(30)} ${String(r.violations).padStart(6)} / budget ${r.budget}`,
        );
        if (r.over) console.log(`        ${r.note ?? ''}`);
      });
  }

  const failed = rows.filter(r => r.over);
  if (failed.length > 0) {
    console.error(
      `\n${failed.length} invariant(s) OVER BUDGET: ${failed.map(f => f.invariant).join(', ')}`,
    );
    console.error('Something regressed, or a fix moved data without moving its budget.');
    process.exit(1);
  }

  const debt = rows.filter(r => r.violations > 0).length;
  console.log(`\nall ${rows.length} invariants within budget (${debt} carrying known debt)`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
