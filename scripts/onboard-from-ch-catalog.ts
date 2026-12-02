/**
 * Onboard (or repair) a product by hydrating its variants straight from the
 * CardHedger catalog, instead of parse-checklist -> create -> match.
 *
 *   npx tsx scripts/onboard-from-ch-catalog.ts <productId> "<CH set name>" [--write]
 *
 * Three steps, in this order, because each unblocks the next:
 *   1. products.ch_set_name   -- without it the nightly catalog cron skips the
 *                                product (listActiveProductsWithCHSet filters
 *                                on it) and hydrate refuses to run at all.
 *   2. refreshSetCatalog      -- pulls the set into ch_set_cache.
 *   3. hydrateVariantsFromCatalog -- REPLACES the product's variants with one
 *                                row per catalog card, each born with
 *                                cardhedger_card_id already set. No matching
 *                                pass is needed, which also sidesteps the
 *                                number-only tier picking a wrong parallel.
 *
 * Dry by default; nothing is written without --write. The dry run still calls
 * CardHedger's set-search, so you can see whether the name resolves and how
 * busy the set is before committing to it.
 *
 * Before --write, confirm the catalog really is this product's. Card-number
 * SET EQUALITY is the strongest cheap check: a sibling set can look plausible
 * by name and carry a different checklist (2026 Bowman Sapphire Baseball vs
 * 2026 Bowman Chrome Sapphire Baseball differ by a numeric base run). See the
 * Sapphire entry in CHANGELOG.
 */
import fs from 'node:fs';
import path from 'node:path';

// lib/supabase builds its client at MODULE scope, so .env.local must be loaded
// BEFORE those modules are imported. A static import hoists above this call and
// fails with "supabaseUrl is required" before main() runs -- which is exactly
// what happened writing this script. Hence the dynamic imports inside main().
// Same pattern as scripts/verify-data-invariants.ts.
function loadEnvLocal(): void {
  // In a worktree, .env.local routinely has a BLANK SUPABASE_SERVICE_ROLE_KEY
  // (CLAUDE.md gotcha #9 -- env-key sprawl), so fall back to the main checkout.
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
      if (!val) continue;                               // blank never wins
      if ((process.env[key] ?? '').trim()) continue;    // first non-blank wins
      process.env[key] = val;
    }
  }
}

function die(msg: string): never {
  console.error(msg);
  process.exit(1);
}

async function main() {
  const [productId, chSetName] = process.argv.slice(2).filter(a => a !== '--write');
  const WRITE = process.argv.includes('--write');
  if (!productId || !chSetName) {
    die('usage: npx tsx scripts/onboard-from-ch-catalog.ts <productId> "<CH set name>" [--write]');
  }

  loadEnvLocal();
  const need = ['SUPABASE_SERVICE_ROLE_KEY', 'CARDHEDGER_API_KEY'];
  const missing = need.filter(k => !(process.env[k] ?? '').trim());
  if (!(process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').trim()) {
    missing.push('NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL)');
  }
  if (missing.length) {
    die(`Missing required env: ${missing.join(', ')}\nRun: vercel env pull .env.local`);
  }

  const { supabaseAdmin } = await import('../lib/supabase');
  const { refreshSetCatalog } = await import('../lib/cardhedger-catalog');
  const { hydrateVariantsFromCatalog } = await import('../lib/variants-from-catalog');
  const { searchSets } = await import('../lib/cardhedger');

  const { data: product, error } = await supabaseAdmin
    .from('products')
    .select('id, name, ch_set_name, lifecycle_status, is_active, sport_id')
    .eq('id', productId)
    .single();
  if (error || !product) die(`product lookup failed: ${error?.message ?? 'not found'}`);

  console.log(`product      ${product.name}`);
  console.log(`lifecycle    ${product.lifecycle_status}  active=${product.is_active}`);
  console.log(`ch_set_name  ${product.ch_set_name ?? 'NULL'}  ->  ${chSetName}`);

  // Confirm CH actually knows this name before storing it. An unknown set name
  // stores fine and then makes card-search return the FULL corpus rather than
  // an error -- silently wrong, which is worse than failing.
  const { sets } = await searchSets(chSetName);
  const exact = sets.find(s => s.set_name === chSetName);
  if (!exact) {
    console.log(`\nCardHedger has no set named exactly "${chSetName}". Closest:`);
    for (const s of sets.slice(0, 8)) {
      console.log(`   ${s.set_name}  [${s.category}] 30d=${s.thirty_day_sales}`);
    }
    die('\nrefusing: an unknown set name makes card-search return the whole corpus.');
  }
  console.log(`CH set       confirmed (${exact.category}, 30d sales ${exact.thirty_day_sales})`);

  const { data: pps } = await supabaseAdmin
    .from('player_products').select('id').eq('product_id', productId);
  const ppIds = (pps ?? []).map(r => r.id as string);
  let beforeVariants = 0;
  // 200-UUID chunks: Kong rejects a longer .in() URL (gotcha #11).
  for (let i = 0; i < ppIds.length; i += 200) {
    const { count } = await supabaseAdmin
      .from('player_product_variants')
      .select('id', { count: 'exact', head: true })
      .in('player_product_id', ppIds.slice(i, i + 200));
    beforeVariants += count ?? 0;
  }
  console.log(`variants now ${beforeVariants}  (hydrate REPLACES all of these)`);

  if (!WRITE) {
    console.log('\nDRY RUN — nothing written. Re-run with --write to apply.');
    return;
  }

  const { error: upErr } = await supabaseAdmin
    .from('products').update({ ch_set_name: chSetName }).eq('id', productId);
  if (upErr) die(`set ch_set_name failed: ${upErr.message}`);
  console.log('\n[1/3] ch_set_name set');

  console.log('[2/3] refreshing CH catalog...');
  console.log(`      ${JSON.stringify(await refreshSetCatalog(chSetName, { productId }))}`);

  console.log('[3/3] hydrating variants...');
  const hy = await hydrateVariantsFromCatalog(productId);
  console.log(`      inserted=${hy.insertedCount} deleted=${hy.deletedCount} catalogCards=${hy.catalogCards}`);
  console.log(`      autoCreatedPlayers=${hy.autoCreatedPlayers} autoCreatedPlayerProducts=${hy.autoCreatedPlayerProducts}`);
  console.log(`      scopedOut=${hy.scopedOutByCardNumber} productScopeSize=${hy.productScopeSize} phase3FilteredByScope=${hy.phase3FilteredByScope}`);
  if (hy.skippedPlayers.length) {
    console.log(`      skippedPlayers (${hy.skippedPlayers.length}):`);
    for (const s of hy.skippedPlayers.slice(0, 20)) {
      console.log(`         ${s.playerName} (${s.catalogRows} catalog rows)`);
    }
  }
  console.log(`      ${hy.durationMs}ms`);
  console.log('\nNext: refresh pricing, then npx tsx scripts/verify-data-invariants.ts');
}

main().catch(e => die(`FAILED: ${e instanceof Error ? e.message : String(e)}`));
