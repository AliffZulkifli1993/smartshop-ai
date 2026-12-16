// Builds the public online demo in the docs folder, which GitHub Pages serves. Run: npm.cmd run demo
// It reads sample-data only. It never opens the data folder, so saved prices and billing details cannot get into the demo.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../app/store.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), out = process.argv[2] ?? join(root, 'docs');
const READ_AT = '2026-12-15T09:00:00Z'; // The day the sample prices were read. It keeps every build the same.
const FILES = ['milo-1kg-real-sample.csv', 'more-items-2026-12-15.csv', 'lazada-ratings-2026-12-15.csv', 'five-more-items-2026-12-15.csv'];
const SEARCH = { Shopee: 'https://shopee.com.my/search?keyword=', Lazada: 'https://www.lazada.com.my/catalog/?q=', 'TikTok Shop': 'https://www.tiktok.com/search?q=' };

const temp = mkdtempSync(join(tmpdir(), 'smartshop-demo-'));
let state;
try {
  const store = openStore(temp, () => new Date(READ_AT));
  for (const f of FILES) { const r = store.importCsv(readFileSync(join(root, 'sample-data', f), 'utf8'), true); if (r.skipped) throw new Error(`${f}: ${r.skipped} rows skipped.`); }
  state = store.state(); store.close();
} finally { rmSync(temp, { recursive: true, force: true }); }

// A public page should not name a real seller beside a warning, use a shop's photos, or link to prices that have since changed.
const names = new Map(), seller = (s) => { if (s == null) return null; if (!names.has(s)) names.set(s, `Sample seller ${names.size + 1}`); return names.get(s); };
const links = new Map();
for (const p of state.products) {
  for (const l of p.listings) {
    l.url = SEARCH[l.platform] + encodeURIComponent(`${p.name} ${p.size}`.trim());
    Object.assign(l, { seller: seller(l.seller), image: null, title: `${p.name} ${p.size}`.trim() + (l.match === 'exact' ? '' : ' (similar listing)') });
    links.set(l.id, l);
  }
  p.otherRatings = [];
}
state.alerts = state.alerts.map((a) => ({ ...a, url: links.get(a.listing_id).url, title: links.get(a.listing_id).title }));
Object.assign(state, { billing: null, lastRun: null, lastFiles: [] });

const page = join(root, 'app', 'public');
const swap = (text, from, to) => { if (text.split(from).length !== 2) throw new Error(`Expected once in index.html: ${from}`); return text.replace(from, to); };
let html = readFileSync(join(page, 'index.html'), 'utf8');
html = swap(html, '<title>SmartShop AI</title>', `<title>SmartShop AI demo</title>
<meta name="description" content="Online demo of SmartShop AI, a price comparison app for Malaysia. Sample prices only.">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'">
<meta name="theme-color" content="#123f6e">
<meta name="apple-mobile-web-app-title" content="SmartShop AI">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon-192.png">
<link rel="apple-touch-icon" href="icon-180.png">`);
html = swap(html, '<script type="module" src="app.js">', '<script type="module" src="demo.js"></script>\n<script type="module" src="app.js">');
html = swap(html, '<div class="hero">', '<p class="sample"><strong>Online demo with sample prices.</strong> They were read on 15 Dec 2026 and are not today’s prices. Not connected to Shopee, Lazada, TikTok Shop or any bank. <button id="install" hidden>Install app</button></p>\n<div class="hero">');
html = swap(html, 'Today’s deals', 'Sample deals');

mkdirSync(out, { recursive: true });
for (const f of ['app.js', 'basket.mjs', 'style.css']) cpSync(join(page, f), join(out, f));
for (const f of ['demo.js', 'sw.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png']) cpSync(join(root, 'tools', f), join(out, f));
writeFileSync(join(out, 'index.html'), html);
writeFileSync(join(out, 'data.json'), JSON.stringify(state));
writeFileSync(join(out, '.nojekyll'), '');
console.log(`Built the demo in ${out}: ${state.products.length} products, ${links.size} listings.`);
