// Local web server. It listens on this PC only and never contacts the shopping platforms.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore, UserError } from './store.mjs';
import { popupNewAlerts, showPopup } from './notify.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.SMARTSHOP_PORT ?? 4791);
const address = `http://127.0.0.1:${PORT}`;
const pages = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/basket.mjs': ['basket.mjs', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
const openBrowser = () => { if (process.argv.includes('--open')) spawn('cmd', ['/c', 'start', '', address], { detached: true, stdio: 'ignore' }).unref(); };
const log = (message) => console.log(`${new Date().toISOString()} ${message}`);
let store;
const popups = () => popupNewAlerts(store).then((r) => { if (r) log(`Pop-up: ${r}`); }).catch((e) => log(`Pop-up failed: ${e.message}`));

const actions = {
  '/api/preview': (b) => store.importCsv(b.csv, false),
  '/api/import': (b) => store.importCsv(b.csv, true),
  '/api/row-preview': (b) => store.importRows([b.row ?? {}], false),
  '/api/row': (b) => store.importRows([b.row ?? {}], true),
  '/api/goals': (b) => store.setGoals(b.id, b.budget ?? null, b.target ?? null),
  '/api/match': (b) => store.setMatch(b.id, b.match),
  '/api/rating': (b) => store.setRating(b.id, b),
  '/api/other-rating': (b) => store.setOtherRating(b.id, b),
  '/api/reviews': (b) => store.addReviews(b.id, b.text),
  '/api/alerts-read': (b) => store.readAlerts(b.id ?? null),
  '/api/settings': (b) => store.setSettings(b),
  '/api/billing': (b) => store.setBilling(b),
  '/api/billing-delete': () => store.deleteBilling(),
  '/api/check': () => store.check(false),
  '/api/popup-test': () => showPopup({ title: 'SmartShop AI: test', text: 'Pop-ups are working. New price alerts will appear here.' }),
  '/api/delete-product': (b) => store.deleteProduct(b.id, b.name),
};

async function body(req) {
  const parts = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 3_000_000) throw new UserError('That file is too large. The limit is 3 MB.'); parts.push(c); }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')) ?? {}; } catch { throw new UserError('The request could not be read.'); }
}

const server = createServer(async (req, res) => {
  const send = (status, data, type = 'application/json', extra = {}) => {
    res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'self'; img-src 'self' https:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'", ...extra });
    res.end(type === 'application/json' ? JSON.stringify(data) : data);
  };
  try {
    // These checks stop other websites open in the browser from reading or changing the saved data.
    const hosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
    if (!hosts.includes(req.headers.host)) return send(403, { error: 'Not allowed.' });
    const path = new URL(req.url, address).pathname;
    if (req.method === 'GET') {
      if (pages[path]) return send(200, readFileSync(join(root, 'app', 'public', pages[path][0])), pages[path][1]);
      if (path === '/api/ping') return send(200, { app: 'SmartShop AI' });
      if (path === '/api/state') return send(200, store.state());
      if (path === '/export.csv') return send(200, store.exportCsv(), 'text/csv', { 'content-disposition': 'attachment; filename="smartshop-export.csv"' });
      if (path === '/template.csv') return send(200, readFileSync(join(root, 'sample-data', 'template.csv')), 'text/csv', { 'content-disposition': 'attachment; filename="smartshop-template.csv"' });
      return send(404, { error: 'Not found.' });
    }
    if (req.method !== 'POST' || !Object.hasOwn(actions, path)) return send(404, { error: 'Not found.' });
    if (!/^application\/json/.test(req.headers['content-type'] ?? '') || !hosts.some((h) => req.headers.origin === `http://${h}`)) return send(403, { error: 'Not allowed.' });
    send(200, { result: await actions[path](await body(req)) ?? null });
    popups();
  } catch (e) {
    if (e instanceof UserError) return send(400, { error: e.message });
    log(`ERROR ${e.stack}`);
    if (!res.headersSent) send(500, { error: 'Something went wrong and nothing more was saved. See the SmartShop AI window for details.' });
  }
});

server.on('error', async (e) => {
  if (e.code === 'EADDRINUSE') {
    const other = await fetch(`${address}/api/ping`).then((r) => r.json()).catch(() => null);
    if (other?.app === 'SmartShop AI') { openBrowser(); log('SmartShop AI is already running.'); return; }
    log(`Port ${PORT} is used by another program. Set SMARTSHOP_PORT to a free port and start again.`);
  } else log(`ERROR ${e.message}`);
  process.exitCode = 1;
});
server.listen(PORT, '127.0.0.1', () => {
  store = openStore(process.env.SMARTSHOP_DATA ?? join(root, 'data'));
  log(`SmartShop AI is running at ${address}. Close this window to stop it.`);
  let lastAuto = 0;
  const daily = () => {
    try { if (store.dailyIsDue()) { const s = store.check(true); if (s) log(`Daily check finished: ${JSON.stringify(s)}`); } } catch (e) { log(`Daily check failed: ${e.message}`); }
    // The repeated alert check. One second of slack keeps it on time when the timer fires slightly early.
    try {
      const every = store.settings().check_minutes * 60_000;
      if (every && Date.now() - lastAuto >= every - 1000) {
        lastAuto = Date.now(); const s = store.check(false, true);
        if (s.alerts || s.files.length) log(`Alert check finished: ${JSON.stringify(s)}`);
      }
    } catch (e) { log(`Alert check failed: ${e.message}`); }
    popups();
  };
  daily();
  setInterval(daily, 60_000);
  openBrowser();
});
