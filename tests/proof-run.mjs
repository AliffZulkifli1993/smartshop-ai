// Test run: real Milo prices first, then clearly labelled simulated changes. It uses its own temporary database.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../app/store.mjs';
import { rm } from '../app/rules.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'smartshop-proof-'));
let now = new Date('2026-12-15T08:00:00Z');
const store = openStore(dir, () => now);
const out = ['# SmartShop AI test run', ''], results = [];
const check = (name, pass) => { results.push(pass); out.push(`- ${pass ? 'PASS' : 'FAIL'}: ${name}`); };
try {
  const first = store.importCsv(readFileSync(join(root, 'sample-data', 'milo-1kg-real-sample.csv'), 'utf8'), true);
  let p = store.products()[0], best = p.listings[0];
  out.push('## Part 1: real prices seen on 15 December 2026', '', '| Platform | Seller | Price | Shipping | Total | Rating | Result |', '|---|---|---|---|---|---|---|');
  for (const l of p.listings) out.push(`| ${l.platform} | ${l.seller ?? 'Unknown'} | ${rm(l.latest.price)} | ${rm(l.latest.shipping)} | ${rm(l.total)} | ${l.latest.rating ?? 'unknown'} | ${l.id === p.bestId ? 'Best value' : l.match === 'different' ? 'Different product' : l.risk.signs.length ? `Check carefully: ${l.risk.signs.join(' ')}` : l.total == null ? 'Total cannot be confirmed' : 'Compared'} |`);
  out.push('', `Best value: ${best.platform}, ${rm(best.total)}. ${p.why.join(' ')}`, `No matching listing: ${p.missing.join(', ') || 'none'}.`, '');
  check('6 real listings were imported', first.added === 6);
  check('The RM25.90 Lazada total is recommended, not the lower RM20.99 price with unknown shipping', p.bestId === best.id && best.platform === 'Lazada' && best.total === 2590);
  check('The unusually low RM15.50 price is marked for checking', p.listings.some((l) => l.latest.price === 1550 && l.risk.signs.length));
  check('The different brand on TikTok Shop is not compared', p.missing.includes('TikTok Shop'));

  out.push('', '## Part 2: simulated changes (not real prices)', '');
  store.setGoals(p.id, null, 2400);
  now = new Date('2026-12-16T00:00:00Z');
  const base = 'SIMULATED';
  writeFileSync(join(store.inbox, 'simulated-day-2.csv'), ['platform,product_name,variant_or_size,price_myr,voucher_myr,shipping_myr,rating,review_count,product_url,checked_at,source_note',
    `Lazada,Milo Activ-Go Softpack,1kg,18.90,1.00,4.90,4.9,480,https://www.lazada.com.my/products/pdp-i1621832442.html,2026-12-16 07:55,${base}`,
    `Shopee,Milo Activ-Go Softpack,1kg,RM18 - RM25,,,,,https://shopee.com.my/product/29913856/1512173107,2026-12-16 07:55,${base}`,
    `Shopee,Milo Activ-Go Softpack,1kg,9.90,,0,,,https://shopee-my-deals.example/milo,2026-12-16 07:55,${base}`].join('\n'));
  const run = store.check(true), alerts = store.state().alerts;
  out.push('Alerts created by the 8:00 AM check:', '', ...alerts.map((a) => `- ${a.platform}: ${a.message}`), '', `Rows refused: ${run.files[0].detail}`, '');
  const kinds = alerts.map((a) => a.kind);
  check('A drop of 10% or more created an alert', kinds.includes('drop')); check('Reaching the RM24.00 target created an alert', kinds.includes('target')); check('A new voucher created an alert', kinds.includes('promo'));
  check('An unclear price range and a fake shop link were both refused', run.files[0].detail.includes('2 skipped'));
  check('Running the check again made no duplicate alerts', store.check(false).alerts === 0);
} finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
out.push('', `Result: ${results.filter(Boolean).length} of ${results.length} checks passed.`, '');
mkdirSync(join(root, 'test-output'), { recursive: true });
writeFileSync(join(root, 'test-output', 'test-run.md'), out.join('\n'));
console.log(out.join('\n'));
if (results.includes(false)) process.exitCode = 1;
