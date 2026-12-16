import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { analyseReviews, checkRow, checkUrl, guessMatch, parseCsv, parseDate, parseMoney } from '../app/rules.mjs';
import { openStore } from '../app/store.mjs';
import { popupText } from '../app/notify.mjs';
import { cleanQty, planBasket, readBasket } from '../app/public/basket.mjs';

const START = new Date('2026-12-15T08:00:00Z');
const links = { Shopee: 'https://shopee.com.my/product/1/', Lazada: 'https://www.lazada.com.my/products/pdp-i', 'TikTok Shop': 'https://www.tiktok.com/view/product/' };
const row = (platform, id, price, extra = {}) => ({ platform, product_name: 'Test Milo', variant_or_size: '1kg', price_myr: price, shipping_myr: '5',
  rating: '4.8', review_count: '200', seller_name: 'Seller', product_url: links[platform] + id, checked_at: '2026-12-15 15:00', ...extra });
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'smartshop-')); let now = START;
  const store = openStore(dir, () => now);
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  return { store, dir, setNow: (d) => { now = new Date(d); }, add: (...rows) => store.importRows(rows, true), one: () => store.products()[0] };
}

test('money, dates and links are never guessed', () => {
  assert.equal(parseMoney('RM 1,234.50'), 123450); assert.equal(parseMoney('19.99'), 1999);
  for (const bad of ['', '10-15', 'RM5 ~ RM9', '-4', 'abc', '1,23', '12.345', '1e3']) assert.equal(parseMoney(bad), null, bad);
  assert.equal(parseDate('2026-12-15 15:33'), '2026-12-15T07:33:00.000Z'); assert.equal(parseDate('5/12/2026 3:05 PM'), '2026-12-05T07:05:00.000Z');
  for (const bad of ['31/2/2026', '12/15/2026', 'yesterday', '2026-12-15 25:00']) assert.equal(parseDate(bad), null, bad);
  assert.equal(checkUrl('https://shopee.com.my/product/1/2?x=1#y', 'Shopee'), 'https://shopee.com.my/product/1/2');
  for (const bad of ['http://shopee.com.my/a', 'https://shopee.com.my.evil.com/a', 'https://evilshopee.com.my/a', 'https://shopee.com.my@evil.com/', 'javascript:alert(1)', 'https://lazada.com.my/a']) assert.equal(checkUrl(bad, 'Shopee'), null, bad);
});
test('a different pack size is not treated as the same product', () => {
  assert.equal(guessMatch('1kg', 'Milo 1000g'), 'exact'); assert.equal(guessMatch('1kg', 'Milo 900g'), 'different');
  assert.equal(guessMatch('1kg', 'Milo 400g / 1kg / 2kg'), 'unsure'); assert.equal(guessMatch('1kg', 'Milo refill'), 'unsure');
});
test('bad rows are skipped with a reason, and unclear details become unknown', () => {
  assert.ok(checkRow(row('Shopee', 1, '10-15'), START).errors[0].includes('not one clear'));
  assert.ok(!checkRow(row('Shopee', 1, '10', { checked_at: '2027-01-01' }), START).ok);
  assert.ok(!checkRow(row('Shopee', 1, '10', { voucher_myr: '10' }), START).ok);
  const c = checkRow(row('Shopee', 1, '10', { rating: '9', review_count: '2.1K', shipping_myr: 'maybe' }), START);
  assert.ok(c.ok); assert.deepEqual([c.value.rating, c.value.reviewCount, c.value.shipping], [null, null, null]); assert.equal(c.warnings.length, 4);
});
test('CSV handles quotes, line breaks, semicolons and Excel marks', () => {
  assert.equal(parseCsv('﻿platform,product_name,price_myr,product_url\r\nShopee,"A, ""B""\nC",1,x\r\n')[0].product_name, 'A, "B"\nC');
  assert.equal(parseCsv('platform;product_name;price_myr;product_url\nShopee;A;1;x')[0].price_myr, '1');
  assert.throws(() => parseCsv('platform,price_myr\na,1'), /missing these columns/); assert.throws(() => parseCsv('platform,product_name,price_myr,product_url\n"a,b,1,x'), /never closed/);
});
test('preview saves nothing, and importing twice saves once', (t) => {
  const { store } = setup(t);
  assert.equal(store.importRows([row('Shopee', 1, '20')], false).added, 1); assert.equal(store.products().length, 0);
  store.importRows([row('Shopee', 1, '20')], true);
  assert.equal(store.importRows([row('Shopee', 1, '20')], true).duplicates, 1); assert.equal(store.products()[0].listings[0].history.length, 1);
});
test('best value uses the full cost, and unknown shipping cannot win', (t) => {
  const { add, one } = setup(t);
  add(row('Shopee', 1, '20', { shipping_myr: '9' }), row('Lazada', 1, '22', { shipping_myr: '4' }), row('TikTok Shop', 1, '18', { shipping_myr: '' }));
  const p = one(); assert.equal(p.listings[0].platform, 'Lazada'); assert.equal(p.bestId, p.listings[0].id); assert.equal(p.listings[0].total, 2600);
  assert.deepEqual(p.missing, []); assert.equal(p.listings.find((l) => l.platform === 'TikTok Shop').total, null);
});
test('budget is respected and reported honestly', (t) => {
  const { store, add, one } = setup(t);
  add(row('Shopee', 1, '20', { rating: '3.6' }), row('Lazada', 1, '24'));
  store.setGoals(1, 2600, null); assert.equal(one().listings[0].platform, 'Shopee');
  store.setGoals(1, 1000, null); assert.equal(one().bestId, null); assert.match(one().reason, /budget of RM10.00/);
});
test('suspicious listings are flagged and never recommended', (t) => {
  const { add, one } = setup(t);
  add(row('Shopee', 1, '40'), row('Lazada', 1, '42'), row('TikTok Shop', 1, '41'), row('Shopee', 2, '15', { original_price_myr: '100' }));
  const p = one(), bad = p.listings.find((l) => l.latest.price === 1500); assert.equal(bad.risk.level, 'high'); assert.notEqual(p.bestId, bad.id);
});
test('a drop of exactly 10% alerts once; 9% does not; small drops add up', (t) => {
  const { store, add, setNow } = setup(t);
  const next = (day, price) => { setNow(`2026-12-${day}T08:00:00Z`); return add(row('Shopee', 1, price, { checked_at: `2026-12-${day} 15:00` })).alerts.map((a) => a.kind); };
  next(15, '100'); assert.deepEqual(next(16, '91'), []); assert.deepEqual(next(17, '90'), ['drop']);
  assert.equal(store.check(false).alerts, 0); assert.deepEqual(next(18, '85'), []); assert.deepEqual(next(19, '81'), ['drop']);
});
test('target alerts include shipping, and repeat only after the price goes back up', (t) => {
  const { store, add, setNow } = setup(t);
  add(row('Shopee', 1, '20')); assert.equal(store.setGoals(1, null, 2400).length, 0); assert.equal(store.setGoals(1, null, 2500)[0].kind, 'target'); assert.equal(store.setGoals(1, null, 2500).length, 0);
  setNow('2026-12-16T08:00:00Z'); add(row('Shopee', 1, '21', { checked_at: '2026-12-16 10:00' }));
  assert.equal(add(row('Shopee', 1, '20', { checked_at: '2026-12-16 12:00' })).alerts[0].kind, 'target');
});
test('new vouchers alert, but old prices and different products do not', (t) => {
  const { add, store } = setup(t);
  add(row('Shopee', 1, '50')); assert.equal(add(row('Shopee', 1, '50', { voucher_myr: '2', checked_at: '2026-12-15 15:30' })).alerts[0].kind, 'promo');
  assert.equal(add(row('Lazada', 1, '50', { checked_at: '2026-12-01' }), row('Lazada', 1, '20', { checked_at: '2026-12-02' })).alerts.length, 0);
  assert.equal(add(row('Lazada', 2, '50', { same_product: 'no', checked_at: '2026-12-15 10:00' }), row('Lazada', 2, '20', { same_product: 'no' })).alerts.length, 0);
  assert.equal(store.state().alerts.length, 1);
});
test('any sale alerts the first time, once per promotion, and again if it returns or improves', (t) => {
  const { add, store } = setup(t);
  const at = (time, price, original, extra = {}) => add(row('Shopee', 1, price, { original_price_myr: original, checked_at: `2026-12-15 ${time}`, ...extra })).alerts.map((a) => a.kind);
  assert.deepEqual(at('10:00', '90', '100'), ['promo']); assert.match(store.state().alerts[0].message, /On sale: RM90.00, listed as RM100.00 before \(10% off\)/);
  assert.equal(store.check(false).alerts, 0); assert.deepEqual(at('11:00', '89', '100'), []); assert.deepEqual(at('12:00', '85', '100'), ['promo']);
  assert.deepEqual(at('13:00', '85', ''), []); assert.deepEqual(at('14:00', '85', '100'), ['promo']);
  assert.deepEqual(at('15:00', '85', '100', { voucher_myr: '3' }), ['promo']); assert.match(store.state().alerts[0].message, /Voucher: RM3.00 off/);
});
test('each new alert is handed to the pop-up once, and the off switch works', (t) => {
  const { add, store } = setup(t);
  add(row('Shopee', 1, '90', { original_price_myr: '100' }), row('Lazada', 1, '90', { original_price_myr: '100' }), row('TikTok Shop', 1, '90', { original_price_myr: '100' }));
  const text = popupText(store.takeNewAlerts()); assert.equal(text.title, 'SmartShop AI: 3 new alerts'); assert.match(text.text, /and 1 more$/);
  assert.deepEqual(store.takeNewAlerts(), []);
  store.setSettings({ drop_percent: 10, stale_days: 2, popups: 0 }); add(row('Shopee', 2, '90', { original_price_myr: '100' }));
  assert.deepEqual(store.takeNewAlerts(), []); store.setSettings({ drop_percent: 10, stale_days: 2, popups: 1 }); assert.deepEqual(store.takeNewAlerts(), []);
  add(row('Shopee', 3, '90', { original_price_myr: '100' })); assert.match(popupText(store.takeNewAlerts()).text, /^Test Milo on Shopee: On sale/);
});
test('ratings show by platform, survive price updates, and can be corrected by hand', (t) => {
  const { add, store, one, setNow } = setup(t), by = (name) => one().ratings.find((r) => r.platform === name);
  add(row('Lazada', 1, '20', { rating: '5', review_count: '100', review_highlights: 'Packaged well (8); Arrived early (5)' }), row('Lazada', 2, '20', { rating: '4', review_count: '300', review_highlights: 'Packaged well (2)' }),
    row('Shopee', 1, '20', { rating: '', review_count: '' }));
  assert.deepEqual(by('Lazada'), { platform: 'Lazada', listings: 2, rated: 2, rating: 4.25, reviews: 400, highlights: [{ label: 'Packaged well', count: 10 }, { label: 'Arrived early', count: 5 }] });
  assert.equal(by('Shopee').rating, null); assert.equal(by('Shopee').reviews, null); assert.equal(by('TikTok Shop').listings, 0);
  const id = one().listings.find((l) => l.platform === 'Shopee').id;
  store.setRating(id, { rating: 4.7, reviewCount: 250, highlights: 'Fast delivery' }); assert.equal(by('Shopee').rating, 4.7);
  setNow('2026-12-16T08:00:00Z'); add(row('Shopee', 1, '19', { rating: '', review_count: '', checked_at: '2026-12-16 10:00' })); assert.equal(by('Shopee').rating, 4.7); assert.equal(by('Shopee').reviews, 250);
  add(row('Shopee', 1, '19', { rating: '1', checked_at: '2026-12-01' })); assert.equal(by('Shopee').rating, 4.7);
  assert.throws(() => store.setRating(id, { rating: 6 }), /up to 5/); assert.throws(() => store.setRating(id, { reviewCount: 1.5 }), /whole number/);
  const again = store.importCsv(store.exportCsv(), true); assert.equal(again.added + again.updated + again.skipped, 0);
});
test('a rating from another seller is shown but never changes the score or the average', (t) => {
  const { add, store, one } = setup(t); add(row('Lazada', 1, '20'), row('Shopee', 1, '20', { rating: '', review_count: '' }));
  const before = one(), r = { platform: 'Shopee', rating: 4.9, reviewCount: 500, seller: 'Other', url: links.Shopee + 9 };
  store.setOtherRating(1, r); const after = one(); assert.equal(after.otherRatings[0].rating, 4.9);
  assert.deepEqual(after.ratings, before.ratings); assert.deepEqual(after.listings, before.listings); assert.equal(after.bestId, before.bestId);
  assert.throws(() => store.setOtherRating(1, { ...r, url: 'https://evil.example/1' }), /not a secure/); assert.throws(() => store.setOtherRating(1, { ...r, rating: 7 }), /up to 5/);
  store.deleteProduct(1, 'Test Milo'); assert.equal(store.products().length, 0);
});
test('an older database is upgraded without losing ratings', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'smartshop-old-')); const first = openStore(dir, () => START); first.importRows([row('Lazada', 1, '20')], true); first.close();
  const db = new DatabaseSync(join(dir, 'smartshop.db')); for (const c of ['rating', 'review_count', 'highlights', 'rated_at']) db.exec(`ALTER TABLE listings DROP COLUMN ${c}`); db.close();
  const next = openStore(dir, () => START); t.after(() => { next.close(); rmSync(dir, { recursive: true, force: true }); });
  const l = next.products()[0].listings[0]; assert.deepEqual([l.latest.rating, l.latest.review_count, l.latest.price], [4.8, 200, 2000]);
});
test('reviews understand simple negatives in English and Malay', () => {
  const r = analyseReviews(['Original and fast delivery', 'Barang tak rosak, terbaik', 'Not fake', 'Barang palsu!', 'ok']);
  assert.deepEqual([r.positive, r.negative, r.unclear], [3, 1, 1]); assert.equal(r.themes['Genuine product'].bad, 1);
});
test('contact details in reviews are removed, and deleting needs the right name', (t) => {
  const { store, dir, add } = setup(t);
  add(row('Shopee', 1, '20')); store.addReviews(1, 'Good, call 012-345 6789 or a.b@example.com');
  assert.ok(!readFileSync(join(dir, 'smartshop.db')).includes('345 6789')); assert.throws(() => store.deleteProduct(1, 'wrong'), /Nothing was deleted/);
  store.deleteProduct(1, 'Test Milo'); assert.equal(store.products().length, 0);
});
test('the daily check reads the inbox, keeps bad files for fixing, and runs once a day', (t) => {
  const { store, setNow } = setup(t);
  writeFileSync(join(store.inbox, 'good.csv'), `platform,product_name,price_myr,product_url\nShopee,A,5,${links.Shopee}1`); writeFileSync(join(store.inbox, 'bad.csv'), 'nothing useful');
  setNow('2026-12-15T23:59:00Z'); assert.equal(store.dailyIsDue(), false); setNow('2026-12-16T00:00:00Z'); assert.equal(store.dailyIsDue(), true);
  assert.equal(store.check(true).listings, 1); assert.equal(store.check(true), null); assert.equal(store.dailyIsDue(), false);
  assert.equal(readdirSync(join(store.inbox, 'done')).length, 1); assert.equal(readdirSync(join(store.inbox, 'needs-fixing')).length, 1);
});
test('an export can be imported again without changes', (t) => {
  const { store, add } = setup(t); add(row('Shopee', 1, '20', { listing_title: '=HYPERLINK("x") 1kg' }));
  assert.ok(store.exportCsv().includes("'=HYPERLINK")); const r = store.importCsv(store.exportCsv(), true); assert.equal(r.duplicates, 1); assert.equal(r.skipped, 0);
});
test('the repeated check finds alerts once, waits for files still copying, and does not pile up records', (t) => {
  const { add, store, dir } = setup(t), file = join(dir, 'inbox', 'new.csv'); add(row('Shopee', 1, '100'));
  assert.equal(store.settings().check_minutes, 5);
  writeFileSync(file, `platform,product_name,variant_or_size,price_myr,original_price_myr,product_url,checked_at\nShopee,Test Milo,1kg,80,100,${links.Shopee}1,2026-12-15 15:30\n`);
  assert.equal(store.check(false, true).files.length, 0); const old = new Date(Date.now() - 60_000); utimesSync(file, old, old);
  const r = store.check(false, true); assert.equal(r.files.length, 1); assert.ok(r.alerts >= 1); assert.equal(store.check(false, true).alerts, 0);
  for (let i = 0; i < 70; i++) store.check(false, true);
  assert.equal(store.state().lastFiles[0].name, 'new.csv');
  const db = new DatabaseSync(join(dir, 'smartshop.db')); const n = db.prepare('SELECT count(*) AS n FROM runs').get().n; db.close(); assert.ok(n <= 51, `${n} records`);
  store.setSettings({ drop_percent: 10, stale_days: 2, popups: 1, check_minutes: 0 }); assert.equal(store.settings().check_minutes, 0);
  for (const bad of [-1, 61, 2.5, '5']) assert.throws(() => store.setSettings({ check_minutes: bad }), /whole number/);
});
test('billing details are checked, kept out of exports, and can be deleted', (t) => {
  const { add, store } = setup(t), ok = { name: '  Test Person ', address: 'No 1, Jalan Test\r\n\r\n 50450 Kuala Lumpur ', phone: '+60 12-345 6789', email: 'test@example.com' };
  add(row('Shopee', 1, '20')); assert.equal(store.state().billing, null);
  store.setBilling(ok); const { saved_at, ...b } = store.state().billing; assert.ok(saved_at);
  assert.deepEqual({ ...b }, { name: 'Test Person', address: 'No 1, Jalan Test\n50450 Kuala Lumpur', phone: '+60 12-345 6789', email: 'test@example.com' });
  for (const bad of [{}, { name: '  ' }, { phone: '123' }, { phone: 'call me 0123456789' }, { email: 'nope' }, { email: 'a b@example.com' }, { email: 'a@example' }, { name: 'x'.repeat(101) }, { address: 'x'.repeat(301) }]) assert.throws(() => store.setBilling(bad), /Enter|too long/, JSON.stringify(bad).slice(0, 40));
  assert.equal(store.state().billing.name, 'Test Person'); assert.ok(!/Test Person|test@example|345 6789/.test(store.exportCsv()));
  store.setBilling({ name: 'Only Name' }); assert.equal(store.state().billing.email, null);
  store.deleteBilling(); assert.equal(store.state().billing, null);
});
test('the web server refuses requests from other websites', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'smartshop-web-')), port = 4798;
  const p = spawn(process.execPath, [new URL('../app/server.mjs', import.meta.url).pathname.slice(1).replaceAll('%20', ' ')], { env: { ...process.env, SMARTSHOP_DATA: dir, SMARTSHOP_PORT: String(port) } });
  t.after(async () => { const gone = new Promise((r) => p.once('exit', r)); p.kill(); await gone; rmSync(dir, { recursive: true, force: true }); });
  await new Promise((ok, no) => { p.stdout.once('data', ok); p.once('exit', no); });
  const url = `http://127.0.0.1:${port}`, post = (headers) => fetch(`${url}/api/check`, { method: 'POST', body: '{}', headers });
  assert.equal((await post({ 'content-type': 'application/json', origin: 'https://evil.example' })).status, 403); assert.equal((await post({ 'content-type': 'text/plain', origin: url })).status, 403);
  assert.equal((await post({ 'content-type': 'application/json', origin: url })).status, 200); assert.equal((await fetch(`${url}/../data/smartshop.db`)).status, 404);
});

const offer = (platform, price, shipping, extra = {}) => ({ id: `${platform}${price}`, platform, seller: `${platform} ${price}`, match: 'exact', stale: false, risk: { level: 'none' }, latest: { price, voucher: extra.voucher ?? null, shipping }, ...extra });
const PLACES = ['Shopee', 'Lazada', 'TikTok Shop'], things = (...lists) => lists.map((listings, i) => ({ p: { id: i + 1, name: `P${i + 1}`, size: '', listings }, qty: 1 }));
test('the basket splits across platforms when that is cheaper', () => {
  const r = planBasket(things([offer('Shopee', 1000, 200), offer('Lazada', 1500, 0)], [offer('Shopee', 3000, 500), offer('Lazada', 2000, 300)]), PLACES);
  assert.equal(r.best.total, 3500); assert.deepEqual(r.best.lines.map((x) => x.l.platform), ['Shopee', 'Lazada']);
  assert.deepEqual(r.single.map((s) => [s.total, s.difference, s.missing.length]), [[4700, 1200, 0], [3800, 300, 0], [null, null, 2]]);
});
test('the basket never counts unknown shipping as free', () => {
  const r = planBasket(things([offer('Shopee', 1000, null), offer('Lazada', 1500, 490)]), PLACES), [shopee] = r.single;
  assert.equal(r.best.total, 1990); assert.equal(r.best.lines[0].l.platform, 'Lazada'); assert.equal(r.best.lines[0].rival.limit, 990);
  assert.deepEqual([shopee.total, shopee.known, shopee.room], [null, 1000, 990]);
  const only = planBasket(things([offer('Shopee', 1000, null)]), PLACES).best; assert.deepEqual([only.total, only.known, only.unknown.length], [null, 1000, 1]);
});
test('one platform shows the lowest it could cost when some shipping is unknown', () => {
  const r = planBasket(things([offer('Shopee', 2660, 0), offer('Shopee', 2099, null), offer('Lazada', 2100, 490)], [offer('Shopee', 1650, null), offer('Lazada', 1500, 490)]), PLACES), [shopee, lazada] = r.single;
  assert.equal(r.best.total, 4580); assert.deepEqual([shopee.known, shopee.unknown.length, shopee.room, shopee.lines.length], [3749, 2, 831, 2]); assert.equal(lazada.difference, 0);
  const known = planBasket(things([offer('Shopee', 2660, 0), offer('Shopee', 2099, null)]), PLACES).single[0]; assert.equal(known.total, 2660);
});
test('basket quantity can change the best seller, and fees count once', () => {
  const items = things([offer('Shopee', 1000, 800), offer('Lazada', 1300, 0, { voucher: 100 })]); assert.equal(planBasket(items, PLACES).best.total, 1200);
  items[0].qty = 5; const r = planBasket(items, PLACES); assert.equal(r.best.total, 5800); assert.equal(r.best.lines[0].l.platform, 'Shopee');
});
test('the basket avoids suspicious, unconfirmed, old and risky listings', () => {
  const bad = [offer('Shopee', 100, 0, { risk: { level: 'high' } }), offer('Shopee', 200, 0, { match: 'unsure' }), offer('Shopee', 300, 0, { match: 'different' })];
  const r = planBasket(things([...bad, offer('Lazada', 400, 0, { stale: true }), offer('Lazada', 500, 0, { risk: { level: 'caution' } }), offer('Lazada', 900, 0)], bad), PLACES);
  assert.equal(r.best.lines[0].goods, 900); assert.equal(r.best.missing.length, 1); assert.equal(r.best.total, null);
  assert.equal(planBasket(things([offer('Lazada', 400, 0, { stale: true })]), PLACES).best.total, 400);
});
test('a damaged or outdated saved basket is dropped, not guessed', () => {
  const products = [{ id: 1, name: 'A', size: '1kg', listings: [] }];
  for (const bad of [null, '', '{', '{"id":1}', '[null]', '[{"id":2,"name":"A","size":"1kg"}]', '[{"id":1,"name":"B","size":"1kg"}]']) assert.deepEqual(readBasket(bad, products), [], String(bad));
  assert.equal(readBasket('[{"id":1,"name":"A","size":"1kg","qty":3}]', products)[0].qty, 3);
  assert.deepEqual(['2', 'x', -4, 1000, 2.9].map(cleanQty), [2, 1, 1, 99, 2]);
});

test('the online demo is up to date and shows no real seller, photo or private detail', (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url)), out = mkdtempSync(join(tmpdir(), 'smartshop-docs-')); t.after(() => rmSync(out, { recursive: true, force: true }));
  execFileSync(process.execPath, ['--no-warnings', join(root, 'tools', 'build-demo.mjs'), out]);
  for (const f of readdirSync(out)) assert.equal(readFileSync(join(root, 'docs', f), 'utf8'), readFileSync(join(out, f), 'utf8'), `docs/${f} is old. Run: npm.cmd run demo`);
  assert.deepEqual(readdirSync(join(root, 'docs')).sort(), readdirSync(out).sort());
  const text = readFileSync(join(out, 'data.json'), 'utf8'), data = JSON.parse(text);
  const sellers = readdirSync(join(root, 'sample-data')).flatMap((f) => parseCsv(readFileSync(join(root, 'sample-data', f), 'utf8')).map((r) => r.seller_name)).filter(Boolean);
  assert.ok(sellers.length > 20); for (const s of sellers) assert.ok(!text.includes(JSON.stringify(s)), s);
  assert.equal(data.billing, null); assert.ok(data.products.every((p) => p.listings.every((l) => l.image === null && !/pdp-i|\/product\//.test(l.url))));
});
