// Pure rules: reading messy input, total cost, warning signs, review keywords and best-value score.
// Money is held in whole sen (RM1.00 = 100) so that rounding never changes a result.

export const PLATFORMS = ['Shopee', 'Lazada', 'TikTok Shop'];
const HOSTS = {
  'Shopee': ['shopee.com.my', 'my.shp.ee'],
  'Lazada': ['lazada.com.my'],
  'TikTok Shop': ['tiktok.com'],
};
export const COLUMNS = ['platform', 'product_name', 'variant_or_size', 'price_myr', 'original_price_myr', 'voucher_myr',
  'shipping_myr', 'rating', 'review_count', 'seller_name', 'product_url', 'image_url', 'checked_at',
  'listing_title', 'same_product', 'source_note', 'review_highlights'];

export const rm = (sen) => sen == null ? 'unknown' : `RM${(sen / 100).toFixed(2)}`;
const text = (v, max = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().replace(/^'(?=[=+\-@])/, '').slice(0, max);

export function parseMoney(value) {
  const s = text(value).replace(/^(RM|MYR)\s*/i, '');
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(s)) return null;
  const sen = Math.round(Number(s.replace(/,/g, '')) * 100);
  return sen <= 100_000_000 ? sen : null;
}

// Times without a zone are Malaysia time. 5/12/2026 is read as 5 December.
export function parseDate(value) {
  const s = text(value);
  let y, m, d, hh = 0, mm = 0, pm;
  let x = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|\+08:00)?)?$/);
  let offset = 8;
  if (x) { [, y, m, d, hh = 0, mm = 0] = x; if (x[6] === 'Z') offset = 0; }
  else {
    x = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,? (\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?)?$/i);
    if (!x) return null;
    [, d, m, y, hh = 0, mm = 0, pm] = x;
    if (pm) { if (+hh < 1 || +hh > 12) return null; hh = (+hh % 12) + (/pm/i.test(pm) ? 12 : 0); }
  }
  [y, m, d, hh, mm] = [y, m, d, hh, mm].map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  if (day.getUTCMonth() !== m - 1 || day.getUTCDate() !== d || hh > 23 || mm > 59) return null;
  return new Date(Date.UTC(y, m - 1, d, hh - offset, mm)).toISOString();
}

// "1.8kg" -> { kind: 'g', qty: 1800 }
export function sizesIn(value) {
  const units = { kg: ['g', 1000], g: ['g', 1], gm: ['g', 1], gram: ['g', 1], l: ['ml', 1000], litre: ['ml', 1000], liter: ['ml', 1000], ml: ['ml', 1] };
  return [...String(value ?? '').toLowerCase().matchAll(/(\d+(?:\.\d+)?)\s*(kg|gram|gm|g|ml|litre|liter|l)(?![a-z])/g)]
    .map(([, n, u]) => ({ kind: units[u][0], qty: Math.round(Number(n) * units[u][1]) })).filter((s) => s.qty > 0);
}

export function guessMatch(size, title) {
  if (!title) return 'exact'; // No separate title: the person has said that this is the product.
  const want = sizesIn(size)[0];
  const found = sizesIn(title);
  if (!want || !found.length) return 'unsure';
  const same = found.filter((f) => f.kind === want.kind && f.qty === want.qty).length;
  return same === found.length ? 'exact' : same ? 'unsure' : 'different';
}

export function checkUrl(value, platform) {
  let u;
  try { u = new URL(text(value, 2000)); } catch { return null; }
  const ok = u.protocol === 'https:' && !u.username && !u.port
    && HOSTS[platform].some((h) => u.hostname === h || u.hostname.endsWith('.' + h));
  return ok ? `https://${u.hostname}${u.pathname}` : null;
}

// "Packaged well (83); Arrived early (57)" -> [{ label, count }]. The count is optional.
export function parseHighlights(value) {
  return String(value ?? '').split(/[;\n]/).map((s) => text(s, 80)).filter(Boolean).slice(0, 12).map((s) => {
    const x = s.match(/^(.+?)\s*\((\d{1,7})\)$/);
    return x ? { label: x[1], count: Number(x[2]) } : { label: s, count: null };
  });
}
// One average per platform. A listing with more reviews counts for more.
export function ratingsByPlatform(listings) {
  return PLATFORMS.map((platform) => {
    const own = listings.filter((l) => l.platform === platform && l.match === 'exact');
    const rated = own.filter((l) => l.latest.rating != null);
    const weight = (l) => Math.max(l.latest.review_count ?? 1, 1);
    const sum = rated.reduce((n, l) => n + weight(l), 0);
    const counts = new Map();
    for (const l of own) for (const h of l.highlights) if (h.count) counts.set(h.label, (counts.get(h.label) ?? 0) + h.count);
    return { platform, listings: own.length, rated: rated.length,
      rating: sum ? Math.round(rated.reduce((n, l) => n + l.latest.rating * weight(l), 0) / sum * 100) / 100 : null,
      reviews: own.some((l) => l.latest.review_count != null) ? own.reduce((n, l) => n + (l.latest.review_count ?? 0), 0) : null,
      highlights: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([label, count]) => ({ label, count })) };
  });
}

export function checkRow(raw, now = new Date()) {
  const errors = [], warnings = [];
  const key = text(raw.platform).toLowerCase().replace(/[^a-z]/g, '');
  const platform = { shopee: 'Shopee', lazada: 'Lazada', tiktok: 'TikTok Shop', tiktokshop: 'TikTok Shop' }[key];
  const name = text(raw.product_name, 160);
  const size = text(raw.variant_or_size, 60);
  if (!platform) errors.push('Platform must be Shopee, Lazada or TikTok Shop.');
  if (!name) errors.push('Product name is missing.');
  const price = parseMoney(raw.price_myr);
  if (!price) errors.push(text(raw.price_myr) ? `Price "${text(raw.price_myr, 30)}" is not one clear RM amount.` : 'Price is missing.');
  const url = platform ? checkUrl(raw.product_url, platform) : null;
  if (platform && !url) errors.push(text(raw.product_url) ? `The link is not a secure ${platform} Malaysia link. It may be unsafe.` : 'Product link is missing.');

  const money = (field, label) => {
    const s = text(raw[field]);
    if (!s) return null;
    if (/^free$/i.test(s) && field === 'shipping_myr') return 0;
    const v = parseMoney(s);
    if (v == null) warnings.push(`${label} "${s.slice(0, 30)}" is unclear, so it is saved as unknown.`);
    return v;
  };
  let original = money('original_price_myr', 'Original price');
  const voucher = money('voucher_myr', 'Voucher');
  const shipping = money('shipping_myr', 'Shipping fee');
  if (price && voucher != null && voucher >= price) errors.push('The voucher is equal to or more than the price.');
  if (price && original != null && original < price) { warnings.push('Original price is lower than the price, so it is saved as unknown.'); original = null; }

  let rating = null, reviewCount = null;
  if (text(raw.rating)) {
    const n = Number(text(raw.rating));
    if (n > 0 && n <= 5) rating = n; else warnings.push('Rating must be above 0 and up to 5, so it is saved as unknown.');
  }
  if (text(raw.review_count)) {
    const s = text(raw.review_count).replace(/,/g, '');
    if (/^\d{1,9}$/.test(s)) reviewCount = Number(s); else warnings.push('Review count is not a whole number, so it is saved as unknown.');
  }
  let checkedAt = null;
  if (text(raw.checked_at)) {
    checkedAt = parseDate(raw.checked_at);
    if (!checkedAt) errors.push(`Date "${text(raw.checked_at, 30)}" is unclear. Use 2026-12-15 08:00.`);
    else if (new Date(checkedAt) > new Date(now.getTime() + 5 * 60_000)) errors.push('The checked date is in the future.');
  } else warnings.push('No checked date, so this price is treated as out of date.');

  let image = null;
  if (text(raw.image_url)) {
    try { const u = new URL(text(raw.image_url, 2000)); if (u.protocol === 'https:') image = u.href; } catch { /* handled below */ }
    if (!image) warnings.push('The image link is not a secure link, so it is ignored.');
  }
  const title = text(raw.listing_title);
  const said = text(raw.same_product).toLowerCase();
  const match = { yes: 'exact', no: 'different', unsure: 'unsure' }[said] ?? guessMatch(size, title);
  if (match === 'unsure') warnings.push('Please confirm that this is the same product and size.');
  if (shipping == null) warnings.push('Shipping fee is unknown, so the total cannot be confirmed.');
  return {
    ok: !errors.length, errors, warnings,
    value: { platform, name, size, price, original, voucher, shipping, rating, reviewCount, seller: text(raw.seller_name, 120) || null,
      url, image, checkedAt, title: title || `${name} ${size}`.trim(), match, matchSaid: said in { yes: 1, no: 1, unsure: 1 }, note: text(raw.source_note, 200) || null,
      highlights: parseHighlights(raw.review_highlights) },
  };
}

// RFC 4180 style CSV. Accepts the semicolons that some Excel regional settings use.
export function parseCsv(input) {
  const s = String(input).replace(/^﻿/, '');
  const first = s.split(/\r?\n/, 1)[0];
  const sep = first.split(';').length > first.split(',').length ? ';' : ',';
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (quoted) throw new Error('The CSV has a quotation mark that is never closed.');
  if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
  const head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase());
  const missing = ['platform', 'product_name', 'price_myr', 'product_url'].filter((c) => !head.includes(c));
  if (missing.length) throw new Error(`The CSV is missing these columns: ${missing.join(', ')}.`);
  const data = rows.filter((r) => r.some((c) => c.trim()));
  if (data.length > 5000) throw new Error('The CSV has more than 5,000 rows. Split it into smaller files.');
  return data.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

export function toCsv(rows) {
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // Stops Excel running text as a formula.
    return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [COLUMNS, ...rows.map((r) => COLUMNS.map((c) => r[c]))].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

// ---- Reviews: transparent English and Malay keywords, not an AI model ----
const THEMES = {
  'Genuine product': [/\b(original|genuine|authentic|ori|tulen)\b/, /\b(fake|counterfeit|palsu|tiruan|not (original|genuine|authentic|ori)|(tak|tidak|bukan) (original|ori|tulen))\b/],
  'Freshness': [/\b(fresh|long expiry|segar|expiry (is )?(far|long)|expired lambat)\b/, /\b(expired|stale|near expiry|tamat tempoh|dah luput|basi)\b/],
  'Packaging': [/\b(well packed|good packaging|bubble ?wrap|packaging (is )?(good|great|neat)|bungkusan (kemas|elok)|packing (kemas|elok|cantik))\b/, /\b(damaged|broken|torn|dented|leak(ed|ing)?|rosak|koyak|pecah|bocor|kemek)\b/],
  'Delivery': [/\b(fast (delivery|shipping)|quick delivery|arrived (early|fast)|cepat|laju|pantas)\b/, /\b(late|slow (delivery|shipping)|delayed|never arrived|lambat|lewat|tak sampai)\b/],
  'Value and quality': [/\b(good|great|excellent|worth|cheap|recommended|satisfied|bagus|baik|murah|berbaloi|puas hati|terbaik|mantap|sedap)\b/, /\b(bad|poor|terrible|disappointed|expensive|not (good|worth|recommended)|teruk|kecewa|mahal|(tak|tidak) (bagus|berbaloi|puas))\b/],
};
export function analyseReviews(list) {
  const themes = Object.fromEntries(Object.keys(THEMES).map((k) => [k, { good: 0, bad: 0 }]));
  let positive = 0, negative = 0, mixed = 0, unclear = 0;
  for (const review of list) {
    // "not fake" or "tak rosak" is praise, so it must not count as a complaint.
    const t = review.toLowerCase()
      .replace(/\b(not|isn't|no|never|tak|tidak|tiada|bukan) (fake|palsu|tiruan|counterfeit)\b/g, 'genuine')
      .replace(/\b(not|isn't|no|never|tak|tidak|tiada|belum) (damaged?|broken|torn|rosak|koyak|pecah|bocor|late|lambat|expired|bad|mahal|expensive)\b/g, 'good')
      .replace(/\bexpired lambat\b/g, 'long expiry');
    let good = 0, bad = 0;
    for (const [name, [yes, no]] of Object.entries(THEMES)) {
      if (no.test(t)) { themes[name].bad++; bad++; } else if (yes.test(t)) { themes[name].good++; good++; }
    }
    if (good && bad) mixed++; else if (good) positive++; else if (bad) negative++; else unclear++;
  }
  return { count: list.length, positive, negative, mixed, unclear, themes };
}

// ---- Costs, warning signs and score ----
export const itemCost = (s) => s.price - (s.voucher ?? 0);
export const totalCost = (s) => s.shipping == null ? null : itemCost(s) + s.shipping;
export const saleOff = (s) => s.original > s.price ? Math.floor((s.original - s.price) * 100 / s.original) : 0;
export const onSale = (s) => saleOff(s) > 0 || s.voucher > 0;
export const isStale = (s, now, days) => !s.checked_at || now - new Date(s.checked_at) > days * 86_400_000;
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function riskOf(l, others) {
  const signs = []; let high = false;
  const s = l.latest;
  if (others.length >= 3) {
    const mid = median(others.map((o) => itemCost(o.latest)));
    const below = Math.round((1 - itemCost(s) / mid) * 100);
    if (below >= 25) signs.push(`Price is ${below}% below the usual price of the same item.`);
    if (below >= 45) high = true;
  }
  if (s.original && s.price <= s.original * 0.3) signs.push('The claimed discount is 70% or more. The original price may be inflated.');
  if (s.rating != null && s.rating < 3.5 && (s.review_count ?? 0) >= 10) signs.push(`Low rating: ${s.rating} out of 5.`);
  if (s.review_count != null && s.review_count < 5) signs.push(`Only ${s.review_count} review${s.review_count === 1 ? '' : 's'}.`);
  const fake = l.reviews.themes['Genuine product'].bad, old = l.reviews.themes.Freshness.bad;
  if (fake) { signs.push(`${fake} saved review${fake > 1 ? 's say' : ' says'} the item may be fake.`); if (fake > 1) high = true; }
  if (old) signs.push(`${old} saved review${old > 1 ? 's mention' : ' mentions'} expired or stale stock.`);
  return { level: high || signs.length >= 2 ? 'high' : signs.length ? 'caution' : 'none', signs };
}

// Out of 100: price 50, rating 30, number of reviews 20. Unknown details earn no points.
export function scoreOf(l, lowest) {
  const s = l.latest;
  const price = 50 * lowest / Math.max(l.total, 1);
  let rating = 0, reviews = 0;
  if (s.rating != null) {
    const n = s.review_count ?? 0;
    const fair = (n * s.rating + 20 * 4) / (n + 20); // A 5.0 from two people should not beat a 4.9 from hundreds.
    rating = 30 * Math.min(1, Math.max(0, (fair - 3) / 2));
  }
  if (s.review_count != null) reviews = 20 * Math.min(1, Math.log10(s.review_count + 1) / 3);
  const caution = l.risk.level === 'caution' ? -15 : 0;
  return { price: Math.round(price), rating: Math.round(rating), reviews: Math.round(reviews), caution, total: Math.max(0, Math.round(price + rating + reviews + caution)) };
}
