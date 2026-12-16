// All reading and writing of saved data is here, so this is the one file to replace when moving to Dataverse.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PLATFORMS, analyseReviews, checkRow, checkUrl, isStale, itemCost, onSale, parseCsv, parseHighlights, ratingsByPlatform, riskOf, rm, saleOff, scoreOf, sizesIn, toCsv, totalCost } from './rules.mjs';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, size TEXT NOT NULL, key TEXT NOT NULL UNIQUE,
  budget INTEGER, target INTEGER, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  platform TEXT NOT NULL, title TEXT NOT NULL, seller TEXT, url TEXT NOT NULL, image TEXT,
  match TEXT NOT NULL CHECK (match IN ('exact','different','unsure')), UNIQUE (product_id, url));
CREATE TABLE IF NOT EXISTS prices (
  id INTEGER PRIMARY KEY, listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  price INTEGER NOT NULL, original INTEGER, voucher INTEGER, shipping INTEGER, rating REAL, review_count INTEGER,
  note TEXT, checked_at TEXT, recorded_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS prices_listing ON prices (listing_id);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY, listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE, text TEXT NOT NULL,
  UNIQUE (listing_id, text));
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY, listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  price_id INTEGER NOT NULL REFERENCES prices(id) ON DELETE CASCADE, kind TEXT NOT NULL, target INTEGER,
  message TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT);
CREATE TABLE IF NOT EXISTS other_ratings (
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, platform TEXT NOT NULL, rating REAL NOT NULL,
  review_count INTEGER NOT NULL, seller TEXT, url TEXT NOT NULL, note TEXT, saved_at TEXT NOT NULL, PRIMARY KEY (product_id, platform));
CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value REAL NOT NULL);
CREATE TABLE IF NOT EXISTS billing (id INTEGER PRIMARY KEY CHECK (id = 1), name TEXT, address TEXT, phone TEXT, email TEXT, saved_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY, day TEXT UNIQUE, status TEXT NOT NULL, started_at TEXT NOT NULL, summary TEXT);
`;
const DEFAULTS = { drop_percent: 10, stale_days: 2, popups: 1, check_minutes: 5 };
const LIMITS = { drop_percent: [1, 90], stale_days: [1, 30], popups: [0, 1], check_minutes: [0, 60] };

export class UserError extends Error {}

export function openStore(dir, clock = () => new Date()) {
  mkdirSync(dir, { recursive: true });
  const inbox = join(dir, 'inbox');
  for (const d of ['', 'done', 'needs-fixing']) mkdirSync(join(inbox, d), { recursive: true });
  const db = new DatabaseSync(join(dir, 'smartshop.db'));
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  const all = (sql, ...p) => db.prepare(sql).all(...p);
  const get = (sql, ...p) => db.prepare(sql).get(...p);
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  const iso = () => clock().toISOString();
  const transaction = (work, keep = true) => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = work(); db.exec(keep ? 'COMMIT' : 'ROLLBACK'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  // Upgrade for databases made before ratings were kept on the listing, where a price update could lose them.
  if (!all('PRAGMA table_info(listings)').some((c) => c.name === 'rated_at')) transaction(() => {
    db.exec('ALTER TABLE listings ADD COLUMN rating REAL; ALTER TABLE listings ADD COLUMN review_count INTEGER; ALTER TABLE listings ADD COLUMN highlights TEXT; ALTER TABLE listings ADD COLUMN rated_at TEXT;');
    for (const s of all('SELECT * FROM prices WHERE rating IS NOT NULL OR review_count IS NOT NULL ORDER BY coalesce(checked_at, recorded_at), id')) {
      run('UPDATE listings SET rating = ?, review_count = ?, rated_at = ? WHERE id = ?', s.rating, s.review_count, s.checked_at, s.listing_id);
    }
  });

  const settings = () => ({ ...DEFAULTS, ...Object.fromEntries(all('SELECT name, value FROM settings').map((s) => [s.name, s.value])) });
  const history = (listingId) => all('SELECT * FROM prices WHERE listing_id = ? ORDER BY coalesce(checked_at, recorded_at), id', listingId);

  function saveRow(v) {
    const key = `${v.name} ${v.size}`.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, ' ').trim();
    run('INSERT OR IGNORE INTO products (name, size, key, created_at) VALUES (?, ?, ?, ?)', v.name, v.size, key, iso());
    const product = get('SELECT id FROM products WHERE key = ?', key);
    const old = get('SELECT * FROM listings WHERE product_id = ? AND url = ?', product.id, v.url);
    let id = old?.id;
    if (old) {
      // Keep the person's own "same product" answer unless the new row gives one.
      run('UPDATE listings SET title = ?, seller = coalesce(?, seller), image = coalesce(?, image), match = ? WHERE id = ?',
        v.title, v.seller, v.image, v.matchSaid ? v.match : old.match, id);
    } else {
      id = Number(run('INSERT INTO listings (product_id, platform, title, seller, url, image, match) VALUES (?, ?, ?, ?, ?, ?, ?)',
        product.id, v.platform, v.title, v.seller, v.url, v.image, v.match).lastInsertRowid);
    }
    // Blank ratings never erase saved ones, and an older file never replaces newer ones.
    const highlights = v.highlights.length ? JSON.stringify(v.highlights) : null;
    const newer = !old?.rated_at || (v.checkedAt && v.checkedAt >= old.rated_at);
    if (newer && (v.rating != null || v.reviewCount != null || highlights)) {
      run(`UPDATE listings SET rating = coalesce(?, rating), review_count = coalesce(?, review_count), highlights = coalesce(?, highlights),
        rated_at = ? WHERE id = ?`, v.rating, v.reviewCount, highlights, v.checkedAt, id);
    }
    const same = get(`SELECT id FROM prices WHERE listing_id = ? AND checked_at IS ? AND price = ? AND original IS ? AND voucher IS ?
      AND shipping IS ? AND rating IS ? AND review_count IS ?`, id, v.checkedAt, v.price, v.original, v.voucher, v.shipping, v.rating, v.reviewCount);
    if (same) return newer && highlights && highlights !== old?.highlights ? 'updated' : 'duplicate';
    run(`INSERT INTO prices (listing_id, price, original, voucher, shipping, rating, review_count, note, checked_at, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, v.price, v.original, v.voucher, v.shipping, v.rating, v.reviewCount, v.note, v.checkedAt, iso());
    return old ? 'updated' : 'new';
  }

  // With save = false, nothing is kept: the same work is done and then rolled back, so the preview is exact.
  function importRows(rows, save) {
    const result = transaction(() => {
      const lines = rows.map((raw, i) => {
        const c = checkRow(raw, clock());
        return { line: i + 2, platform: c.value.platform ?? String(raw.platform ?? ''), title: c.value.title, price: c.value.price,
          result: c.ok ? saveRow(c.value) : 'skipped', errors: c.errors, warnings: c.warnings };
      });
      const count = (r) => lines.filter((l) => l.result === r).length;
      return { lines, added: count('new'), updated: count('updated'), duplicates: count('duplicate'), skipped: count('skipped') };
    }, save);
    if (save) result.alerts = findAlerts();
    return result;
  }
  const importCsv = (csv, save) => {
    let rows;
    try { rows = parseCsv(csv); } catch (e) { throw new UserError(e.message); }
    if (!rows.length) throw new UserError('The CSV has no product rows.');
    return importRows(rows, save);
  };

  function compare(product) {
    const now = clock(), { stale_days } = settings();
    const listings = all('SELECT * FROM listings WHERE product_id = ? ORDER BY id', product.id).map((l) => {
      const h = history(l.id), latest = { ...h.at(-1), rating: l.rating, review_count: l.review_count };
      return { ...l, latest, highlights: JSON.parse(l.highlights ?? '[]'), off: saleOff(latest), onSale: onSale(latest), history: h.slice(-30).reverse(), total: totalCost(latest), stale: isStale(latest, now, stale_days),
        reviews: analyseReviews(all('SELECT text FROM reviews WHERE listing_id = ? ORDER BY id', l.id).map((r) => r.text)) };
    });
    const exact = listings.filter((l) => l.match === 'exact');
    const size = sizesIn(product.size)[0];
    for (const l of listings) {
      l.risk = l.match === 'exact' ? riskOf(l, exact.filter((o) => o !== l)) : { level: 'none', signs: [] };
      l.per100 = size && l.total != null && l.match === 'exact' ? Math.round(l.total * 100 / size.qty) : null;
    }
    const unit = size ? `100${size.kind}` : null;
    const complete = exact.filter((l) => l.total != null && l.risk.level !== 'high');
    const current = complete.filter((l) => !l.stale);
    const pool = current.length ? current : complete;
    const lowest = Math.min(...pool.map((l) => l.total));
    for (const l of pool) l.score = scoreOf(l, lowest);
    const ranked = [...pool].sort((a, b) => b.score.total - a.score.total || a.total - b.total);
    const affordable = product.budget == null ? ranked : ranked.filter((l) => l.total <= product.budget);
    const best = affordable[0] ?? null;
    const why = [];
    if (best) {
      const rest = pool.filter((l) => l !== best);
      if (!rest.length) why.push('It is the only offer with a confirmed total, so there is nothing to rank it against yet.');
      else if (best.total === lowest) {
        const next = Math.min(...rest.map((l) => l.total));
        why.push(next > best.total ? `Lowest confirmed total: ${rm(next - best.total)} less than the next offer.` : 'Joint lowest confirmed total.');
      } else why.push(`${rm(best.total - lowest)} more than the cheapest confirmed offer, but better rated or reviewed.`);
      if (best.latest.rating != null) why.push(`Rated ${best.latest.rating} out of 5${best.latest.review_count != null ? ` from ${best.latest.review_count} reviews` : ''}.`);
      if (best.risk.signs.length) why.push(...best.risk.signs);
    }
    const reason = best ? null
      : !exact.length ? 'No listing is confirmed as the same product yet.'
      : !exact.some((l) => l.total != null) ? 'No offer has a known shipping fee, so a true total cannot be confirmed.'
      : !complete.length ? 'Every offer with a confirmed total has warning signs.'
      : `No confirmed offer is within your budget of ${rm(product.budget)}.`;
    const order = new Map(ranked.map((l, i) => [l.id, i]));
    listings.sort((a, b) => (b === best) - (a === best) || (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99)
      || (b.match === 'exact') - (a.match === 'exact') || a.latest.price - b.latest.price);
    return { ...product, unit, listings, ratings: ratingsByPlatform(listings), otherRatings: all('SELECT * FROM other_ratings WHERE product_id = ?', product.id), bestId: best?.id ?? null, bestIsOld: !!best?.stale, why, reason,
      missing: PLATFORMS.filter((p) => !exact.some((l) => l.platform === p)) };
  }
  const products = () => all('SELECT * FROM products ORDER BY id').map(compare);

  function findAlerts() {
    const now = clock(), { drop_percent, stale_days } = settings();
    const made = [];
    for (const p of products()) for (const l of p.listings) {
      const h = history(l.id), cur = h.at(-1);
      if (l.match !== 'exact' || isStale(cur, now, stale_days)) continue;
      const last = (kind) => get('SELECT * FROM alerts WHERE listing_id = ? AND kind = ? ORDER BY id DESC LIMIT 1', l.id, kind);
      const add = (kind, message, target = null) => {
        const warn = l.risk.level === 'high' ? ' Warning: this listing has signs of a suspicious offer.' : '';
        run('INSERT INTO alerts (listing_id, price_id, kind, target, message, created_at) VALUES (?, ?, ?, ?, ?, ?)', l.id, cur.id, kind, target, message + warn, iso());
        made.push({ kind, product: p.name, platform: l.platform, message: message + warn });
      };

      // Compare with the highest price in 30 days, or since the last drop alert, so several small drops still count.
      const drop = last('drop');
      if (drop?.price_id !== cur.id) {
        const from = drop ? h.findIndex((s) => s.id === drop.price_id) : 0;
        const earlier = h.slice(Math.max(from, 0), -1).filter((s) => now - new Date(s.checked_at ?? s.recorded_at) <= 30 * 86_400_000);
        if (earlier.length) {
          const high = Math.max(...earlier.map(itemCost)), cost = itemCost(cur);
          if ((high - cost) * 100 >= high * drop_percent) add('drop', `Price dropped ${Math.floor((high - cost) * 100 / high)}%, from ${rm(high)} to ${rm(cost)} before shipping.`);
        }
      }

      const total = totalCost(cur);
      if (p.target != null && total != null && total <= p.target) {
        const t = last('target');
        const from = t ? h.findIndex((s) => s.id === t.price_id) : -1;
        const stillBelow = t && t.target === p.target && from >= 0 && h.slice(from).every((s) => totalCost(s) != null && totalCost(s) <= p.target);
        if (!stillBelow) add('target', `Total with shipping is ${rm(total)}. Your target is ${rm(p.target)}.`, p.target);
      }

      // Alert on any sale or voucher, once per promotion. Alert again if it ends and returns, or gets clearly better.
      if (onSale(cur)) {
        const t = last('promo');
        const from = t ? h.findIndex((s) => s.id === t.price_id) : -1;
        const told = from >= 0 && h.slice(from).every(onSale)
          && (cur.voucher ?? 0) <= (h[from].voucher ?? 0) && saleOff(cur) < saleOff(h[from]) + 5;
        if (!told) add('promo', [saleOff(cur) ? `On sale: ${rm(cur.price)}, listed as ${rm(cur.original)} before (${saleOff(cur)}% off).` : '',
          cur.voucher ? `Voucher: ${rm(cur.voucher)} off.` : ''].filter(Boolean).join(' '));
      }
    }
    return made;
  }

  const klDay = () => new Date(clock().getTime() + 8 * 3_600_000).toISOString();
  function readInbox(auto) {
    const files = [];
    for (const name of readdirSync(inbox).filter((f) => /\.csv$/i.test(f)).sort()) {
      if (auto && Date.now() - statSync(join(inbox, name)).mtimeMs < 10_000) continue; // It may still be copying. The next check takes it.
      const stamp = iso().replace(/[:.]/g, '-');
      let folder = 'done', detail;
      try {
        const r = importCsv(readFileSync(join(inbox, name), 'utf8'), true);
        if (r.skipped) folder = 'needs-fixing';
        detail = `${r.added + r.updated} saved, ${r.duplicates} already saved, ${r.skipped} skipped${r.skipped ? ': ' + r.lines.filter((l) => l.errors.length).map((l) => `line ${l.line} ${l.errors.join(' ')}`).join(' | ').slice(0, 800) : ''}`;
      } catch (e) {
        if (!(e instanceof UserError)) throw e;
        folder = 'needs-fixing'; detail = e.message;
      }
      renameSync(join(inbox, name), join(inbox, folder, `${stamp}-${name}`));
      files.push({ name, detail });
    }
    return files;
  }

  // daily = true runs at most once per Malaysia calendar day, even if the app and the Windows schedule both try.
  // auto = true is the repeated check while the app is open. Old check records are cleared so they do not pile up.
  function check(daily, auto = false) {
    const day = daily ? klDay().slice(0, 10) : null;
    let id;
    if (daily) {
      id = transaction(() => {
        const old = get('SELECT * FROM runs WHERE day = ?', day);
        if (old && (old.status === 'ok' || clock() - new Date(old.started_at) < 10 * 60_000)) return null;
        if (old) { run("UPDATE runs SET status = 'running', started_at = ? WHERE id = ?", iso(), old.id); return old.id; }
        return Number(run("INSERT INTO runs (day, status, started_at) VALUES (?, 'running', ?)", day, iso()).lastInsertRowid);
      });
      if (id == null) return null;
    } else id = Number(run("INSERT INTO runs (status, started_at) VALUES ('running', ?)", iso()).lastInsertRowid);
    try {
      const before = get('SELECT coalesce(max(id), 0) AS n FROM alerts').n;
      const files = readInbox(auto);
      findAlerts();
      const listings = products().flatMap((p) => p.listings);
      const summary = { files, listings: listings.length, outOfDate: listings.filter((l) => l.stale).length,
        alerts: get('SELECT count(*) AS n FROM alerts WHERE id > ?', before).n };
      run("UPDATE runs SET status = 'ok', summary = ? WHERE id = ?", JSON.stringify(summary), id);
      if (auto) run("DELETE FROM runs WHERE day IS NULL AND id <= ? - 50 AND coalesce(summary, '') NOT LIKE '{\"files\":[{%'", id);
      return summary;
    } catch (e) {
      run("UPDATE runs SET status = 'failed', summary = ? WHERE id = ?", JSON.stringify({ error: e.message }), id);
      throw e;
    }
  }
  const dailyIsDue = () => klDay().slice(11, 16) >= '08:00' && get('SELECT status FROM runs WHERE day = ?', klDay().slice(0, 10))?.status !== 'ok';

  const need = (row, what) => { if (!row) throw new UserError(`That ${what} no longer exists.`); return row; };
  return {
    importCsv, importRows, check, dailyIsDue, products, inbox, settings,
    state() {
      const last = get('SELECT * FROM runs ORDER BY started_at DESC, id DESC LIMIT 1');
      return { now: iso(), products: products(), settings: settings(), billing: get('SELECT name, address, phone, email, saved_at FROM billing WHERE id = 1') ?? null,
        lastFiles: JSON.parse(get("SELECT summary FROM runs WHERE summary LIKE '{\"files\":[{%' ORDER BY id DESC LIMIT 1")?.summary ?? '{}').files ?? [],
        lastRun: last && { ...last, summary: last.summary && JSON.parse(last.summary) },
        alerts: all(`SELECT a.*, l.platform, l.url, l.title, p.name AS product, p.size FROM alerts a JOIN listings l ON l.id = a.listing_id
          JOIN products p ON p.id = l.product_id ORDER BY a.id DESC LIMIT 200`) };
    },
    setGoals(id, budget, target) {
      need(get('SELECT id FROM products WHERE id = ?', id), 'product');
      for (const v of [budget, target]) if (v != null && !(Number.isInteger(v) && v > 0)) throw new UserError('Enter an RM amount above zero, or leave it blank.');
      run('UPDATE products SET budget = ?, target = ? WHERE id = ?', budget, target, id);
      return findAlerts();
    },
    setMatch(id, match) {
      need(get('SELECT id FROM listings WHERE id = ?', id), 'listing');
      if (!['exact', 'different', 'unsure'].includes(match)) throw new UserError('Unknown choice.');
      run('UPDATE listings SET match = ? WHERE id = ?', match, id);
      return findAlerts();
    },
    setRating(id, { rating = null, reviewCount = null, highlights = '' }) {
      need(get('SELECT id FROM listings WHERE id = ?', id), 'listing');
      if (rating != null && !(typeof rating === 'number' && rating > 0 && rating <= 5)) throw new UserError('Enter a rating above 0 and up to 5, such as 4.8.');
      if (reviewCount != null && !(Number.isSafeInteger(reviewCount) && reviewCount >= 0)) throw new UserError('Enter the number of reviews as a whole number.');
      const list = parseHighlights(highlights);
      transaction(() => {
        run('UPDATE listings SET rating = ?, review_count = ?, highlights = ?, rated_at = ? WHERE id = ?', rating, reviewCount, list.length ? JSON.stringify(list) : null, iso(), id);
        run('UPDATE prices SET rating = ?, review_count = ? WHERE id = ?', rating, reviewCount, history(id).at(-1).id); // Keeps the export complete.
      });
    },
    // A rating from a seller that is not in the comparison. It is shown for information and never affects the score.
    setOtherRating(id, { platform, rating, reviewCount, seller, url, note }) {
      need(get('SELECT id FROM products WHERE id = ?', id), 'product');
      if (!PLATFORMS.includes(platform)) throw new UserError('Platform must be Shopee, Lazada or TikTok Shop.');
      const link = checkUrl(url, platform);
      if (!link) throw new UserError(`The link is not a secure ${platform} Malaysia link.`);
      if (!(typeof rating === 'number' && rating > 0 && rating <= 5)) throw new UserError('Enter a rating above 0 and up to 5, such as 4.8.');
      if (!(Number.isSafeInteger(reviewCount) && reviewCount > 0)) throw new UserError('Enter the number of reviews as a whole number.');
      run('INSERT OR REPLACE INTO other_ratings VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, platform, rating, reviewCount,
        String(seller ?? '').slice(0, 120) || null, link, String(note ?? '').slice(0, 200) || null, iso());
    },
    addReviews(id, input) {
      need(get('SELECT id FROM listings WHERE id = ?', id), 'listing');
      const lines = String(input ?? '').split(/\r?\n/).map((s) => s.trim()
        .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email removed]').replace(/(?:\+?6?0)1\d[- ]?\d{3,4}[- ]?\d{4}/g, '[phone removed]').slice(0, 1000)).filter(Boolean);
      if (!lines.length) throw new UserError('Paste at least one review, one per line.');
      if (lines.length > 500) throw new UserError('Paste up to 500 reviews at a time.');
      transaction(() => lines.forEach((t) => run('INSERT OR IGNORE INTO reviews (listing_id, text) VALUES (?, ?)', id, t)));
    },
    // Each alert is handed out once, even if the app and the Windows schedule run together. With pop-ups off,
    // alerts are still marked as handled, so turning pop-ups on later does not bring up old ones.
    takeNewAlerts() {
      return transaction(() => {
        const from = get("SELECT value FROM settings WHERE name = 'last_popup'")?.value ?? 0;
        const to = get('SELECT coalesce(max(id), 0) AS n FROM alerts').n;
        if (to === from) return [];
        run("INSERT INTO settings VALUES ('last_popup', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", to);
        return settings().popups ? all(`SELECT a.message, l.platform, p.name AS product FROM alerts a JOIN listings l ON l.id = a.listing_id
          JOIN products p ON p.id = l.product_id WHERE a.id > ? AND a.read_at IS NULL ORDER BY a.id`, from) : [];
      });
    },
    readAlerts(id) { id == null ? run('UPDATE alerts SET read_at = ? WHERE read_at IS NULL', iso()) : run('UPDATE alerts SET read_at = ? WHERE id = ?', iso(), id); },
    setSettings(input) {
      for (const [name, [min, max]] of Object.entries(LIMITS)) {
        const v = input[name] ?? settings()[name];
        if (!(Number.isInteger(v) && v >= min && v <= max)) throw new UserError(`Enter a whole number from ${min} to ${max}.`);
      }
      for (const name of Object.keys(LIMITS)) run('INSERT INTO settings VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value', name, input[name] ?? settings()[name]);
    },
    // The person's own details. They stay in this database, are never exported or sent, and can be deleted.
    setBilling(input) {
      const clean = (v) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0B-\x1F\x7F]/g, ' ').split('\n').map((x) => x.trim()).filter(Boolean).join('\n');
      const name = clean(input.name).replace(/\n/g, ' '), address = clean(input.address), phone = clean(input.phone).replace(/\n/g, ' '), email = clean(input.email);
      if (!name && !address && !phone && !email) throw new UserError('Enter at least one billing detail.');
      if (name.length > 100) throw new UserError('The name is too long. The limit is 100 characters.');
      if (address.length > 300) throw new UserError('The address is too long. The limit is 300 characters.');
      const digits = phone.replace(/\D/g, '').length;
      if (phone && (!/^\+?[\d\s()-]+$/.test(phone) || digits < 8 || digits > 15)) throw new UserError('Enter a phone number such as 012-345 6789.');
      if (email && (email.length > 254 || !/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email))) throw new UserError('Enter an email address such as name@example.com.');
      run('INSERT OR REPLACE INTO billing VALUES (1, ?, ?, ?, ?, ?)', name || null, address || null, phone || null, email || null, iso());
    },
    deleteBilling() { run('DELETE FROM billing'); },
    deleteProduct(id, name) {
      const p = need(get('SELECT * FROM products WHERE id = ?', id), 'product');
      if (p.name !== name) throw new UserError('Nothing was deleted. The product was not confirmed.');
      run('DELETE FROM products WHERE id = ?', id);
    },
    exportCsv() {
      const money = (v) => v == null ? '' : (v / 100).toFixed(2);
      return toCsv(all(`SELECT l.*, p.name, p.size, s.*, l.match AS m FROM prices s JOIN listings l ON l.id = s.listing_id
        JOIN products p ON p.id = l.product_id ORDER BY p.id, l.id, s.id`).map((r) => ({
        platform: r.platform, product_name: r.name, variant_or_size: r.size, price_myr: money(r.price), original_price_myr: money(r.original),
        voucher_myr: money(r.voucher), shipping_myr: money(r.shipping), rating: r.rating, review_count: r.review_count, seller_name: r.seller,
        product_url: r.url, image_url: r.image, checked_at: r.checked_at, listing_title: r.title,
        same_product: { exact: 'yes', different: 'no', unsure: 'unsure' }[r.m], source_note: r.note,
        review_highlights: JSON.parse(r.highlights ?? '[]').map((x) => x.count == null ? x.label : `${x.label} (${x.count})`).join('; ') })));
    },
    close: () => db.close(),
  };
}
