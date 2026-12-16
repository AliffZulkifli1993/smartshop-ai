import { cleanQty, planBasket, readBasket } from './basket.mjs';
// Set only on the public online demo (see tools/build-demo.mjs). There is no server there, so the parts that need one are left out.
const demo = globalThis.smartshopDemo;
const $ = (s) => document.querySelector(s);
// Builds elements with textContent only, so text from a listing can never run as code.
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return e;
}
const rm = (v) => v == null ? 'Unknown' : `RM${(v / 100).toFixed(2)}`;
const when = (v) => v ? new Date(v).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Unknown';
const tag = (text, kind = '') => h('span', { className: `tag ${kind}` }, text);
let state, tab = 'compare', toastTimer;

function toast(message) { $('#toast').textContent = message; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 7000); }
async function post(path, data = {}) {
  if (demo) return demo.post(path, data);
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j.result;
}
async function refresh() { state = demo ? await demo.state() : await (await fetch('/api/state')).json(); show(); }
const act = (work, done) => async (event) => {
  const b = event?.currentTarget; if (b) b.disabled = true;
  try { const r = await work(); if (done) toast(typeof done === 'function' ? done(r) : done); } catch (e) { toast(e.message === 'Failed to fetch' ? 'SmartShop AI is not running. Start it again.' : e.message); } finally { if (b) b.disabled = false; }
};
function ask(title, message, yes) {
  const d = $('#ask'); d.querySelector('h2').textContent = title; d.querySelector('p').textContent = message; d.querySelector('[value=yes]').textContent = yes;
  d.returnValue = 'no'; d.showModal();
  return new Promise((ok) => d.addEventListener('close', () => ok(d.returnValue === 'yes'), { once: true }));
}
const toSen = (s) => { s = s.trim().replace(/^RM\s*/i, ''); if (!s) return null; if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error('Enter an RM amount such as 25.00.'); return Math.round(Number(s) * 100); };

// Icons stand in for shop photos, so nothing loads from the shopping sites. The first match wins.
const ICONS = [[/keyboard/i, '⌨️'], [/milo/i, '🥤'], [/nescafe/i, '☕'], [/dettol/i, '🧴'], [/mouse$/i, '🖱️'], [/ssd/i, '💾'], [/mouthwash/i, '🪥'], [/vicks/i, '🫙'], [/\btea\b/i, '🍵']];
const picture = (p) => h('span', { className: 'pic icon', 'aria-hidden': 'true' }, ICONS.find(([test]) => test.test(p.name))?.[1] ?? '📦');
const shop = (l, main) => h('a', { className: `button ${main ? 'main' : ''}`, href: l.url, target: '_blank', rel: 'noopener noreferrer' }, `${demo ? 'Search' : 'View'} on ${l.platform}`);

function reviewBox(l) {
  if (demo) return l.highlights.length ? h('details', {}, h('summary', {}, 'What buyers mention'), h('ul', { className: 'small' }, l.highlights.map((x) => h('li', {}, x.count == null ? x.label : `${x.label} (${x.count})`)))) : null;
  const r = l.reviews, box = h('textarea', { rows: 4, 'aria-label': 'Reviews, one per line' });
  const themes = Object.entries(r.themes).filter(([, v]) => v.good || v.bad);
  const s = l.latest, said = (x) => x.count == null ? x.label : `${x.label} (${x.count})`;
  const rating = h('input', { inputMode: 'decimal', value: s.rating ?? '', placeholder: 'e.g. 4.8' }), count = h('input', { inputMode: 'numeric', value: s.review_count ?? '', placeholder: 'e.g. 250' });
  const high = h('input', { value: l.highlights.map(said).join('; '), placeholder: 'e.g. Packaged well (83); Arrived early (57)' });
  const number = (i, name) => { const v = i.value.trim().replace(/,/g, ''); if (!v) return null; if (!/^\d+(\.\d+)?$/.test(v)) throw new Error(`Enter a number for the ${name}.`); return Number(v); };
  return h('details', {}, h('summary', {}, s.rating != null || s.review_count != null ? 'Rating and reviews' : 'Add rating and reviews'), h('div', {},
    l.highlights.length ? [h('h3', {}, 'What buyers mention'), h('ul', { className: 'small' }, l.highlights.map((x) => h('li', {}, said(x))))] : null,
    l.rated_at ? h('p', { className: 'small soft' }, `Rating last updated ${when(l.rated_at)}.`) : null,
    h('div', { className: 'row' }, h('label', { className: 'goal' }, 'Rating out of 5', rating), h('label', { className: 'goal' }, 'Number of reviews', count)),
    h('label', {}, 'What buyers mention', high, h('small', {}, 'Separate with semicolons. Put the number of mentions in brackets if you know it.')),
    h('p', {}, h('button', { onclick: act(async () => { await post('/api/rating', { id: l.id, rating: number(rating, 'rating'), reviewCount: number(count, 'number of reviews'), highlights: high.value }); await refresh(); }, 'Rating saved.') }, 'Save rating')),
    h('h3', {}, 'Review comments'),
    r.count ? [h('p', { className: 'small' }, `${r.positive} positive, ${r.negative} negative, ${r.mixed} mixed, ${r.unclear} unclear.`),
      themes.length ? h('ul', { className: 'small' }, themes.map(([k, v]) => h('li', {}, `${k}: ${v.good} good, ${v.bad} bad`))) : null] : null,
    h('p', { className: 'small soft' }, 'Paste English or Malay reviews, one per line. Leave out names. This looks for keywords and can miss sarcasm or slang.'),
    box, h('p', {}, h('button', { onclick: act(async () => { await post('/api/reviews', { id: l.id, text: box.value }); await refresh(); }, 'Reviews saved.') }, 'Save reviews'))));
}
const numberIn = (i, name) => { const v = i.value.trim().replace(/,/g, ''); if (!v) throw new Error(`Enter the ${name}.`); if (!/^\d+(\.\d+)?$/.test(v)) throw new Error(`Enter a number for the ${name}.`); return Number(v); };
// Shown when a platform has a matching listing but no rating yet.
function quickRating(p, platform) {
  const l = lowestOffer(p, platform);
  if (demo || !l || l.match !== 'exact' || l.latest.rating != null) return null;
  const rating = h('input', { inputMode: 'decimal', placeholder: 'e.g. 4.8' }), count = h('input', { inputMode: 'numeric', placeholder: 'e.g. 250' });
  return h('details', {}, h('summary', {}, 'Add rating'), h('div', {},
    h('p', { className: 'small' }, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, `Open ${l.seller ?? 'the listing'} on ${platform}`), ' and copy its rating.'),
    h('div', { className: 'row' }, h('label', { className: 'goal' }, 'Rating out of 5', rating), h('label', { className: 'goal' }, 'Number of reviews', count),
      h('button', { onclick: act(async () => { await post('/api/rating', { id: l.id, rating: numberIn(rating, 'rating'), reviewCount: numberIn(count, 'number of reviews'), highlights: l.highlights.map((x) => x.count == null ? x.label : `${x.label} (${x.count})`).join('; ') }); await refresh(); }, 'Rating saved.') }, 'Save'))));
}
function ratingsTable(p) {
  const other = (r) => r.rating == null && p.otherRatings.find((o) => o.platform === r.platform);
  return h('div', { className: 'ratings' }, h('h2', {}, 'Ratings and reviews by platform'), h('div', { className: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Platform'), h('th', { className: 'num' }, 'Average rating'), h('th', { className: 'num' }, 'Reviews'), h('th', {}, 'Buyers mention most'))),
    h('tbody', {}, p.ratings.map((r) => h('tr', {}, h('td', {}, r.platform, h('div', { className: 'small soft' }, r.listings ? `${r.rated} of ${r.listings} listings rated` : 'No matching listing saved'), quickRating(p, r.platform)),
      h('td', { className: 'num' }, other(r) ? [h('strong', {}, `${other(r).rating} / 5`), h('div', { className: 'small soft' }, 'Another seller')] : r.rating == null ? 'Not added' : h('strong', {}, `${r.rating} / 5`)),
      h('td', { className: 'num' }, other(r) ? other(r).review_count.toLocaleString('en-MY') : r.reviews == null ? 'Not added' : r.reviews.toLocaleString('en-MY')),
      h('td', { className: 'small' }, other(r) ? ['Rating is for ', h('a', { href: other(r).url, target: '_blank', rel: 'noopener noreferrer' }, other(r).seller ?? 'another listing'), `, not a listing compared here. ${other(r).note ?? ''} It does not affect the score.`]
        : r.highlights.length ? r.highlights.map((x) => `${x.label} (${x.count})`).join(', ') : '—')))))));
}
// What each platform accepts, checked 15 Dec 2026. Shopee: its help centre. Lazada: its help centre. TikTok Shop: Touch 'n Go's own post; bank payment not confirmed.
const PAY = {
  fpx: { label: 'FPX (online banking)', Shopee: ['yes', 'On Shopee: Buy Now, then Online Banking, then your bank. Shopee sends you to your bank to approve the payment.'], Lazada: ['yes', 'On Lazada: Buy Now, then Online Banking, then your bank. Lazada sends you to your bank to approve the payment.'],
    'TikTok Shop': ['unsure', 'Not confirmed for TikTok Shop. Look for online banking at checkout.'] },
  tng: { label: 'Touch ’n Go eWallet', Shopee: ['no', 'Shopee says it does not accept Touch ’n Go eWallet.'], Lazada: ['yes', 'On Lazada: Buy Now, then Touch ’n Go eWallet. Lazada sends you to Touch ’n Go to approve the payment.'],
    'TikTok Shop': ['yes', 'At checkout, choose Touch ’n Go eWallet.'] },
};
const BANKS = ['Maybank', 'CIMB Bank', 'Public Bank', 'RHB Bank', 'Hong Leong Bank', 'AmBank', 'Bank Islam', 'BSN'];
// Made-up login for the demo bank. It opens nothing real. Anyone can read it in this file, so never put a real password here.
const DEMO_LOGIN = { id: '1234', password: 'ABCD' };
// A practice invoice. It is issued by SmartShop AI, never in a platform's name, and every copy says it is not proof of payment.
function invoiceSheet(l, method, reference, paidAt) {
  const b = state.billing ?? {}, s = l.latest, row = (name, value) => h('tr', {}, h('td', {}, name), h('td', { className: 'num' }, value)), info = (name, value) => [h('dt', {}, name), h('dd', {}, value)];
  return h('div', { className: 'sheet' }, h('p', { className: 'stamp' }, 'DEMO ONLY. Not a real invoice or proof of payment.'),
    h('div', { className: 'row between' }, h('div', {}, h('h2', {}, 'Demo invoice'), h('div', { className: 'small' }, 'Issued by SmartShop AI for practice')), h('div', { className: 'mark', 'aria-hidden': 'true' }, 'DEMO')),
    h('dl', {}, info('Invoice number', `INV-${reference}`), info('Date', when(paidAt)), info('Billed to', [b.name ?? 'Demo customer', b.address, b.phone, b.email].filter(Boolean).join('\n')), info('Platform', `${l.platform} (demo)`), info('Seller', l.seller ?? 'Unknown'), info('Payment method', `${method} (demo)`)),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Description'), h('th', { className: 'num' }, 'Amount'))), h('tbody', {}, row(`${l.title} × 1`, rm(s.price)), s.voucher ? row('Voucher', `−${rm(s.voucher)}`) : null,
      row('Shipping', s.shipping == null ? 'Unknown, not included' : s.shipping === 0 ? 'Free' : rm(s.shipping))), h('tfoot', {}, row(l.total == null ? 'Demo total without shipping' : 'Demo total', rm(l.total ?? itemPrice(l))))),
    h('p', { className: 'small' }, `No money was paid and nothing was ordered. ${l.platform} and the seller did not issue this. Do not use it for claims, warranty or tax. For a real purchase, get the invoice from ${l.platform}.`));
}
function showInvoice(l, method, reference, paidAt) {
  const d = $('#buy');
  const print = () => {
    const page = h('div', { id: 'printout' }, invoiceSheet(l, method, reference, paidAt)), title = document.title;
    const clean = () => { page.remove(); document.body.classList.remove('printing'); document.title = title; };
    document.body.append(page); document.body.classList.add('printing'); document.title = `Demo invoice ${reference}`;
    window.addEventListener('afterprint', clean, { once: true }); window.print();
  };
  d.replaceChildren(h('div', {}, invoiceSheet(l, method, reference, paidAt), h('div', { className: 'row' }, h('button', { onclick: () => d.close() }, 'Close'), h('button', { className: 'main', onclick: print }, 'Print or save as PDF'))));
  d.scrollTop = 0;
}
// A practice bank. It uses no bank branding, accepts only the demo login, and never saves or sends what is typed.
function demoBank(l, method) {
  const d = $('#buy'), line = (name, value) => h('div', { className: 'row between' }, h('span', {}, name), h('span', {}, value));
  const amount = l.total ?? itemPrice(l), top = () => h('div', { className: 'demo' }, h('strong', {}, 'DEMO BANK'), h('span', {}, 'Practice only. No money will move.'));
  const reference = `DEMO-${String(Date.now()).slice(-8)}`;
  // Progress through the practice payment. State is done, now, wait or no.
  const steps = (...list) => h('ol', { className: 'steps' }, list.map(([name, state]) => h('li', { className: state }, name, h('small', {}, { done: 'Approved', now: 'Waiting for approval', wait: 'Not started', no: 'Not approved' }[state]))));
  const finish = (title, message, list, paidAt) => d.replaceChildren(h('div', {}, top(), h('h2', {}, title), list, message ? h('p', {}, message) : null,
    line('Amount', rm(amount)), line('Payment method', method), line('Demo reference', reference),
    h('p', { className: 'small' }, h('strong', {}, 'Nothing was ordered and no money was paid. '), `To buy this item, order it on ${l.platform}.`),
    h('div', { className: 'row' }, h('button', { onclick: () => d.close() }, 'Close'), paidAt ? h('button', { className: 'main', onclick: () => showInvoice(l, method, reference, paidAt) }, 'View demo invoice') : null,
      h('a', { className: `button ${paidAt ? '' : 'main'}`, href: l.url, target: '_blank', rel: 'noopener noreferrer', onclick: () => d.close() }, `Order for real on ${l.platform}`))));
  const bankStep = `${method} (demo)`, shopStep = `${l.platform} (demo)`, orderStep = 'Order confirmed (demo)';
  const cancel = () => finish('Demo payment cancelled', null, null);
  // The platform's side of the practice payment. SmartShop AI plays the platform here and contacts nobody.
  const platformCheck = () => d.replaceChildren(h('div', {}, top(), h('h2', {}, `${l.platform} payment check (demo)`), steps([bankStep, 'done'], [shopStep, 'now'], [orderStep, 'wait']),
    h('p', { className: 'small soft' }, l.title), line('Seller', l.seller ?? 'Unknown'), line('Amount received', rm(amount)), line('Demo reference', reference),
    h('p', { className: 'small' }, `You are playing the part of ${l.platform}. This is not connected to ${l.platform}.`),
    h('div', { className: 'row' },
      h('button', { onclick: () => finish(`Demo payment rejected by ${l.platform}`, 'In this demo, the full amount goes back to the demo account.', steps([bankStep, 'done'], [shopStep, 'no'], [orderStep, 'no'])) }, 'Reject'),
      h('button', { className: 'main', onclick: () => finish(`Demo payment approved by ${l.platform}`, null, steps([bankStep, 'done'], [shopStep, 'done'], [orderStep, 'done']), new Date().toISOString()) }, `Approve as ${l.platform}`))));
  const approve = () => d.replaceChildren(h('div', {}, top(), h('h2', {}, 'Approve payment'), line('Pay to', `${l.platform} (demo)`), line('Pay with', method), line('From account', 'Demo account'), line('Demo reference', reference),
    h('p', { className: 'small soft' }, l.title), h('div', { className: 'price' }, rm(amount)), l.total == null ? h('p', { className: 'small' }, 'Shipping is unknown and not included.') : null,
    demo ? null : h('p', { className: 'small' }, 'You are logged in with the demo ID.'),
    h('div', { className: 'row' }, h('button', { onclick: cancel }, 'Cancel payment'), h('button', { className: 'main', onclick: platformCheck }, 'Approve demo payment'))));
  if (demo) return approve(); // The public demo has no login form, so nobody is asked for anything that looks like a bank password.
  const id = h('input', { autocomplete: 'off', autocapitalize: 'none', spellcheck: false }), password = h('input', { type: 'password', autocomplete: 'new-password' }), error = h('p', { className: 'small wrong', role: 'alert' });
  const login = (e) => {
    e.preventDefault();
    const ok = id.value.trim() === DEMO_LOGIN.id && password.value === DEMO_LOGIN.password;
    password.value = '';
    if (ok) return approve();
    error.textContent = 'Wrong demo ID or password. Try again.'; password.focus();
  };
  d.replaceChildren(h('form', { onsubmit: login, autocomplete: 'off' }, top(), h('h2', {}, 'Demo bank login'),
    h('p', { className: 'small' }, h('strong', {}, 'Do not type your real bank ID or password. '), 'Only the demo login works here.'),
    h('label', {}, 'Demo ID', id), h('label', {}, 'Demo password', password), error,
    h('div', { className: 'row' }, h('button', { type: 'button', onclick: cancel }, 'Cancel payment'), h('button', { className: 'main' }, 'Log in'))));
  id.focus();
}
// Shows the total, then either the demo bank or the platform's own page. No payment details are asked for, stored or sent.
const PLACE = demo ? 'in this browser' : 'on this PC';
const BILLING = { name: 'Name', address: 'Address', phone: 'Phone number', email: 'Email address' };
const missingBilling = () => Object.keys(BILLING).filter((k) => !state.billing?.[k]);
let pendingBuy = null; // The purchase to return to once billing is complete.
function needBilling(p, l) {
  const d = $('#buy'), missing = missingBilling();
  const fill = () => { d.close(); go('settings'); pendingBuy = { p: p.id, l: l.id }; $(`#bill-${missing[0]}`).focus(); };
  d.replaceChildren(h('div', {}, h('h2', {}, 'Complete your billing information first'), h('p', {}, 'You cannot buy yet. Please add:'), h('ul', {}, missing.map((k) => h('li', {}, BILLING[k]))),
    h('p', { className: 'small soft' }, 'After you save, you will come back to this item. Your details stay ' + PLACE + '.'),
    h('div', { className: 'row' }, h('button', { onclick: () => d.close() }, 'Cancel'), h('button', { className: 'main', onclick: fill }, 'Complete billing information'))));
  d.showModal();
}
function resumeBuy() {
  if (!pendingBuy || missingBilling().length) return;
  const p = state.products.find((x) => x.id === pendingBuy.p), l = p?.listings.find((x) => x.id === pendingBuy.l); pendingBuy = null;
  if (l && l.match === 'exact' && l.risk.level !== 'high') buy(p, l);
}
function buy(p, l) {
  if (missingBilling().length) return needBilling(p, l);
  const d = $('#buy'), saved = localStorage.getItem('pay'), usable = (k) => PAY[k] && PAY[k][l.platform][0] !== 'no';
  let choice = usable(saved) ? saved : 'fpx';
  const s = l.latest, line = (name, value) => h('div', { className: 'row between' }, h('span', {}, name), h('span', {}, value));
  const bank = h('select', {}, BANKS.map((b) => h('option', {}, b))), bankRow = h('label', { hidden: demo || choice !== 'fpx' }, 'Your bank', bank);
  if (BANKS.includes(localStorage.getItem('bank'))) bank.value = localStorage.getItem('bank');
  const remember = () => { localStorage.setItem('pay', choice); localStorage.setItem('bank', bank.value); };
  const options = Object.entries(PAY).map(([k, m]) => h('label', { className: `pay ${usable(k) ? '' : 'off'}` },
    h('input', { type: 'radio', name: 'pay', checked: k === choice, disabled: !usable(k), onchange: () => { choice = k; bankRow.hidden = demo || k !== 'fpx'; } }), h('span', {}, m.label, h('small', {}, m[l.platform][1]))));
  d.replaceChildren(h('div', {}, h('h2', {}, `Buy on ${l.platform}`), h('p', {}, l.title, h('span', { className: 'small soft' }, ` Seller: ${l.seller ?? 'Unknown'}`)),
    line('Price', rm(s.price)), line('Voucher', s.voucher == null ? 'Unknown' : s.voucher ? `−${rm(s.voucher)}` : 'None'), line('Shipping', s.shipping === 0 ? 'Free' : rm(s.shipping)),
    h('strong', {}, line('Expected total', l.total == null ? 'Cannot confirm' : rm(l.total))), h('p', { className: 'small soft' }, `Price last updated ${when(s.checked_at)}.`),
    l.stale ? h('p', { className: 'small' }, tag('Out of date', 'warn'), 'The price may have changed.') : null,
    l.risk.signs.length ? h('p', { className: 'small' }, tag('Check carefully', 'warn'), l.risk.signs.join(' ')) : null,
    h('fieldset', {}, h('legend', {}, 'How do you want to pay?'), options, bankRow),
    h('p', { className: 'small' }, `The demo bank is for practice only. To really buy this, order and pay on ${l.platform}. SmartShop AI never sees your bank or eWallet details.`),
    h('div', { className: 'row' }, h('button', { onclick: () => d.close() }, 'Cancel'),
      h('button', { className: 'main', onclick: () => { remember(); demoBank(l, choice !== 'fpx' ? PAY.tng.label : demo ? 'FPX' : bank.value); } }, 'Go to demo bank'),
      h('a', { className: 'button', href: l.url, target: '_blank', rel: 'noopener noreferrer', onclick: () => { remember(); d.close(); toast(PAY[choice][l.platform][1]); } }, `Order and pay on ${l.platform}`))));
  d.showModal();
}
const buyButton = (p, l, main) => l.match === 'exact' && l.risk.level !== 'high' ? h('button', { className: main ? 'main' : '', onclick: () => buy(p, l) }, 'Buy') : null;
function historyBox(l) {
  return h('details', {}, h('summary', {}, `Price history: ${l.history.length}`), h('div', { className: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Checked', 'Price', 'Voucher', 'Shipping'].map((t) => h('th', {}, t)))),
    h('tbody', {}, l.history.map((s) => h('tr', {}, h('td', {}, when(s.checked_at)), h('td', { className: 'num' }, rm(s.price)), h('td', { className: 'num' }, rm(s.voucher)), h('td', { className: 'num' }, rm(s.shipping))))))));
}
function listing(p, l) {
  const s = l.latest, off = l.off;
  const setMatch = (match) => act(async () => { await post('/api/match', { id: l.id, match }); await refresh(); }, 'Saved.');
  const matchText = { exact: 'Same product', different: 'Different product', unsure: 'Not confirmed as the same product' }[l.match];
  const cell = (label, ...kids) => h('td', { className: 'num', 'data-label': label }, kids);
  return h('tr', { className: l.match === 'different' ? 'out' : '' },
    h('td', { className: 'wide' }, h('div', { className: 'item' }, picture(p), h('div', {},
      l.id === p.bestId ? tag('Best value', 'good') : null, tag(l.platform),
      l.onSale && !l.stale && l.match === 'exact' ? tag(off ? `Sale: ${off}% off` : `Voucher: ${rm(s.voucher)} off`, 'sale') : null,
      l.match !== 'exact' ? tag(matchText, 'warn') : null,
      l.risk.level === 'high' ? tag('Suspicious: excluded', 'bad') : l.risk.level === 'caution' ? tag('Check carefully', 'warn') : null,
      l.stale ? tag('Out of date', 'warn') : null,
      h('div', {}, l.title), h('div', { className: 'small soft' }, `Seller: ${l.seller ?? 'Unknown'}`),
      l.risk.signs.length ? h('ul', { className: 'small' }, l.risk.signs.map((t) => h('li', {}, t))) : null,
      s.note ? h('div', { className: 'small soft' }, s.note) : null,
      historyBox(l), reviewBox(l),
      demo ? null : h('details', {}, h('summary', {}, 'Is this the same product?'), h('div', { className: 'row' }, h('span', { className: 'small' }, `Now: ${matchText}.`),
        l.match !== 'exact' ? h('button', { onclick: setMatch('exact') }, 'Same product') : null,
        l.match !== 'different' ? h('button', { onclick: setMatch('different') }, 'Different product') : null))))),
    cell('Price', rm(s.price), off ? h('div', { className: 'small' }, `${off}% off`) : null),
    cell('Voucher', s.voucher == null ? 'Unknown' : s.voucher ? `−${rm(s.voucher)}` : 'None'),
    cell('Shipping', s.shipping === 0 ? 'Free' : rm(s.shipping)),
    cell('Total', l.total == null ? h('span', { className: 'small' }, 'Cannot confirm') : h('strong', {}, rm(l.total)), l.per100 != null ? h('div', { className: 'small soft' }, `${rm(l.per100)} per ${p.unit}`) : null),
    cell('Rating', s.rating == null ? 'Unknown' : `${s.rating} / 5`, h('div', { className: 'small soft' }, s.review_count == null ? 'Reviews unknown' : `${s.review_count} reviews`)),
    cell('Score', l.score ? h('span', { title: `Price ${l.score.price}/50, rating ${l.score.rating}/30, reviews ${l.score.reviews}/20${l.score.caution ? `, caution ${l.score.caution}` : ''}` }, `${l.score.total} / 100`) : '—'),
    h('td', { 'data-label': 'Last updated', className: 'small' }, when(s.checked_at)),
    h('td', { className: 'wide' }, h('div', { className: 'row' }, buyButton(p, l), shop(l))));
}
function alertBanner() {
  const unread = state.alerts.filter((a) => !a.read_at);
  if (!unread.length) return [];
  const count = (kind, one, many) => { const n = unread.filter((a) => a.kind === kind).length; return n ? `${n} ${n === 1 ? one : many}` : null; };
  return h('section', { className: 'card banner', role: 'status' }, h('div', { className: 'row between' },
    h('div', {}, h('strong', {}, `${unread.length} unread alert${unread.length === 1 ? '' : 's'}`),
      h('div', { className: 'small' }, [count('promo', 'sale or voucher', 'sales or vouchers'), count('drop', 'price drop', 'price drops'), count('target', 'target reached', 'targets reached')].filter(Boolean).join(', '))),
    h('button', { className: 'main', onclick: () => go('alerts') }, 'View alerts')));
}
function jumpList() {
  return h('section', { className: 'card' }, h('h2', {}, `${state.products.length} products`), h('div', { className: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Product'), PLATFORMS.map((n) => h('th', { className: 'num' }, n)), h('th', { className: 'num' }, 'Best value with shipping'))),
    h('tbody', {}, state.products.map((p) => {
      const best = p.listings.find((l) => l.id === p.bestId), offers = PLATFORMS.map((n) => lowestOffer(p, n));
      const lowest = Math.min(...offers.filter((o) => o?.match === 'exact').map(itemPrice));
      return h('tr', {}, h('td', {}, h('a', { href: `#product-${p.id}` }, `${p.name} ${p.size}`.trim())),
        offers.map((o) => h('td', { className: 'num' }, !o ? h('span', { className: 'small soft' }, 'No match yet') : [
          o.match === 'exact' && itemPrice(o) === lowest ? tag('Lowest', 'good') : null, rm(itemPrice(o)),
          h('div', { className: 'small soft' }, o.match === 'unsure' ? 'Product not confirmed' : o.total == null ? 'Shipping unknown' : o.latest.shipping ? `+ ${rm(o.latest.shipping)} shipping` : 'Free shipping'),
          o.risk.level === 'caution' ? h('div', {}, tag('Check carefully', 'warn')) : null, o.stale ? h('div', {}, tag('Out of date', 'warn')) : null])),
        h('td', { className: 'num' }, best ? [h('strong', {}, rm(best.total)), h('div', { className: 'small soft' }, best.platform), rivalNote(p, best, true)] : h('span', { className: 'small' }, 'Not enough details')));
    })))), h('p', { className: 'small soft' }, 'Platform prices are the lowest saved price after any voucher, before shipping. Listings with warning signs are used only if there is no other. “Best value” needs a known shipping fee and also counts ratings and reviews.'));
}
const PLATFORMS = ['Shopee', 'Lazada', 'TikTok Shop'];
const itemPrice = (l) => l.latest.price - (l.latest.voucher ?? 0);
// An offer with unknown shipping that could still beat the best value, with the shipping fee at which it would.
function rivalNote(p, best, short) {
  const l = p.listings.filter((x) => x.match === 'exact' && x.total == null && !x.stale && x.risk.level === 'none' && itemPrice(x) < best.total).sort((a, b) => itemPrice(a) - itemPrice(b))[0];
  if (!l) return null;
  const limit = rm(best.total - itemPrice(l));
  return short ? h('div', {}, tag(`${l.platform} may be cheaper`, 'sale'), h('div', { className: 'small soft' }, `if shipping is under ${limit}`))
    : h('p', { className: 'small rival' }, h('strong', {}, `${l.platform} may be cheaper. `), `${l.seller ?? 'One seller'} has it at ${rm(itemPrice(l))}, so it would cost less if shipping is under ${limit}. `,
      h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, 'Check the shipping fee'), demo ? '.' : ', then add it in Settings > Add prices.');
}
// Same product first, then listings with no warning signs, then the lowest price.
function lowestOffer(p, platform) {
  const rank = (l) => (l.match === 'exact' ? 0 : 2) + (l.risk.level === 'none' ? 0 : 1);
  return p.listings.filter((l) => l.platform === platform && l.match !== 'different' && l.risk.level !== 'high')
    .sort((a, b) => rank(a) - rank(b) || itemPrice(a) - itemPrice(b))[0];
}
function product(p) {
  const best = p.listings.find((l) => l.id === p.bestId);
  const value = (v) => v == null ? '' : (v / 100).toFixed(2);
  const budget = h('input', { className: 'goal', inputMode: 'decimal', value: value(p.budget), placeholder: 'No limit' });
  const target = h('input', { className: 'goal', inputMode: 'decimal', value: value(p.target), placeholder: 'No alert' });
  return h('section', { className: 'card', id: `product-${p.id}` },
    h('div', { className: 'row between' }, h('div', {}, h('h1', {}, `${p.name} ${p.size}`.trim()), h('p', { className: 'soft small' }, `${p.listings.length} listings saved`)),
      demo ? null : h('div', { className: 'row' }, h('label', {}, 'Budget (RM)', budget), h('label', {}, 'Target total (RM)', target),
        h('button', { onclick: act(async () => { await post('/api/goals', { id: p.id, budget: toSen(budget.value), target: toSen(target.value) }); await refresh(); }, 'Budget and target saved.') }, 'Save'))),
    best ? h('div', { className: 'best' }, h('div', { className: 'row between' }, h('div', {},
      h('div', {}, p.bestIsOld ? 'Best value, based on out-of-date prices' : 'Best value'), h('div', { className: 'price' }, `${rm(best.total)} on ${best.platform}`),
      h('div', { className: 'small' }, `Total including shipping${best.latest.voucher ? ' and voucher' : ''}. Last updated ${when(best.latest.checked_at)}.`),
      h('ul', { className: 'small' }, p.why.map((w) => h('li', {}, w))), rivalNote(p, best)), h('div', { className: 'row' }, buyButton(p, best, true), shop(best), basketButton(p))))
      : h('div', { className: 'best none' }, h('strong', {}, 'No recommendation yet'), h('div', {}, p.reason)),
    p.missing.length ? h('p', { className: 'small' }, `No matching listing saved from ${p.missing.join(' or ')}, so this comparison is not complete.`) : null,
    h('div', { className: 'scroll' }, h('table', { className: 'compare' }, h('thead', {}, h('tr', {}, ['Listing', 'Price', 'Voucher', 'Shipping', 'Total', 'Rating', 'Score', 'Last updated', ''].map((t, i) => h('th', { className: i > 0 && i < 7 ? 'num' : '' }, t)))), h('tbody', {}, p.listings.map((l) => listing(p, l))))),
    ratingsTable(p),
    h('p', { className: 'small soft' }, 'SmartShop AI never buys anything itself. Buy opens the platform, where you check the final price and pay.'),
    demo ? null : h('button', { className: 'danger small', onclick: async () => {
      if (await ask('Delete this product?', `This permanently deletes ${p.name} ${p.size}, with its ${p.listings.length} listings, price history, reviews and alerts. It cannot be undone.`, 'Delete product')) act(async () => { await post('/api/delete-product', { id: p.id, name: p.name }); await refresh(); }, 'Product deleted.')();
    } }, 'Delete product'));
}

// Checks a sale against the other saved listings of the same product. Listings with warning signs are never used as proof.
function verdict(p, l) {
  if (l.risk.level !== 'none') return { rank: 3, label: 'Check carefully', kind: 'warn', why: l.risk.signs.join(' ') };
  const others = p.listings.filter((x) => x !== l && x.match === 'exact' && !x.stale && x.risk.level === 'none');
  if (l.total == null) return { rank: 2, label: 'Shipping unknown', kind: 'warn', why: 'Add the shipping fee to check this deal.' };
  const name = (x) => `${x.seller ?? 'Another seller'} on ${x.platform}`;
  const cheaper = others.filter((x) => x.total != null && x.total < l.total).sort((a, b) => a.total - b.total)[0];
  if (cheaper) return { rank: 2, label: 'Cheaper elsewhere', kind: 'warn', why: `${name(cheaper)} costs ${rm(l.total - cheaper.total)} less, with shipping.` };
  const maybe = others.filter((x) => x.total == null && itemPrice(x) < l.total).sort((a, b) => itemPrice(a) - itemPrice(b))[0];
  if (maybe) return { rank: 1, label: 'May be cheaper elsewhere', kind: '', why: `${name(maybe)} has it at ${rm(itemPrice(maybe))}. It costs less if shipping is under ${rm(l.total - itemPrice(maybe))}.` };
  if (!others.length) return { rank: 1, label: 'Nothing to compare', kind: '', why: 'No other listing is saved to check this price against.' };
  return { rank: 0, label: 'Real deal', kind: 'good', why: `Checked against ${others.length} other listing${others.length === 1 ? '' : 's'} without warning signs. None costs less, even with shipping added here.` };
}
const DEAL_SORTS = { off: ['Biggest discount', (a, b) => b.percent - a.percent], saved: ['Most RM saved', (a, b) => b.saved - a.saved], real: ['Real deals first', (a, b) => a.v.rank - b.v.rank || b.percent - a.percent] };
let dealSort = 'off', dealReal = false;
const allSales = () => state.products.flatMap((p) => p.listings.filter((l) => l.onSale && l.match === 'exact' && l.risk.level !== 'high').map((l) => ({ p, l })));
const currentDeals = () => allSales().filter((d) => !d.l.stale).map(({ p, l }) => {
  const before = Math.max(l.latest.original ?? 0, l.latest.price), saved = before - itemPrice(l);
  return { p, l, before, saved, percent: Math.floor(saved / before * 100), v: verdict(p, l) };
});
function dealsPage() {
  const old = allSales().filter((d) => d.l.stale).length, deals = currentDeals();
  const oldNote = old ? h('p', { className: 'small soft' }, `${old} older deal${old === 1 ? ' is' : 's are'} hidden because the price is more than ${state.settings.stale_days} day${state.settings.stale_days === 1 ? '' : 's'} old. Update prices in Settings > Add prices.`) : null;
  if (!deals.length) return h('section', { className: 'card' }, h('h1', {}, 'Today’s deals'), h('p', {}, 'No current deals. Add a price with its original price or voucher, and it will show here.'), oldNote, h('button', { className: 'main', onclick: () => go('add') }, 'Add prices'));
  const open = (p) => { go('compare'); $(`#product-${p.id}`).scrollIntoView(); };
  const card = (d, top) => h('article', { className: `deal ${top ? 'top' : ''}` }, h('div', { className: 'photo' }, picture(d.p), h('span', { className: 'off' }, d.percent ? `${d.percent}% off` : `${rm(d.saved)} off`)),
    h('div', { className: 'about' }, top ? h('p', { className: 'small soft' }, 'Top real deal') : null, h(top ? 'h2' : 'h3', {}, `${d.p.name} ${d.p.size}`.trim()),
      h('div', { className: 'small soft' }, `${d.l.platform}, ${d.l.seller ?? 'seller unknown'}`),
      h('div', {}, h('span', { className: 'now' }, rm(itemPrice(d.l))), ' ', h('s', { className: 'soft' }, rm(d.before))),
      h('div', { className: 'small' }, `Save ${rm(d.saved)}. `, d.l.total == null ? 'Shipping unknown.' : d.l.latest.shipping ? `${rm(d.l.total)} with shipping.` : 'Free shipping.'),
      d.l.latest.rating == null ? null : h('div', { className: 'small soft' }, `Rated ${d.l.latest.rating} / 5${d.l.latest.review_count == null ? '' : ` from ${d.l.latest.review_count.toLocaleString('en-MY')} reviews`}`),
      h('div', { className: 'check small' }, tag(d.v.label, d.v.kind), h('div', {}, d.v.why)),
      h('div', { className: 'row' }, buyButton(d.p, d.l, true), h('button', { onclick: () => open(d.p) }, 'Compare'), basketButton(d.p))));
  const best = [...deals].sort(DEAL_SORTS.real[1])[0], top = best.v.rank === 0 ? best : null;
  const grid = h('div', { className: 'deals' }), draw = () => {
    const list = deals.filter((d) => d !== top && (!dealReal || d.v.rank === 0)).sort(DEAL_SORTS[dealSort][1]);
    grid.replaceChildren(...(list.length ? list.map((d) => card(d)) : [h('p', {}, top ? 'No other real deals right now.' : 'No real deals right now.')]));
  };
  const sort = h('select', { onchange: () => { dealSort = sort.value; draw(); } }, Object.entries(DEAL_SORTS).map(([k, [t]]) => h('option', { value: k }, t))); sort.value = dealSort;
  const only = h('input', { type: 'checkbox', checked: dealReal, onchange: () => { dealReal = only.checked; draw(); } });
  draw();
  const real = deals.filter((d) => d.v.rank === 0).length, oldest = deals.map((d) => d.l.latest.checked_at).sort()[0];
  return [h('div', { className: 'row between dealhead' }, h('div', {}, h('h1', {}, demo ? 'Sample deals' : 'Today’s deals'), h('p', { className: 'soft' }, `${deals.length} on sale, ${real} checked as a real deal.`)),
    h('div', { className: 'row' }, h('label', { className: 'tick' }, only, 'Real deals only'), h('label', {}, 'Sort by', sort))),
  top ? card(top, true) : null, grid, h('p', { className: 'small soft' }, `Based on your saved prices, the oldest from ${when(oldest)}. “Real deal” means the lowest total among your saved listings without warning signs, not the lowest in the market. Sellers set the original price, so check the final price on the platform.`), oldNote].filter(Boolean);
}
// The basket is kept in this browser only. It holds product names and quantities, never payment details.
const basket = () => readBasket(localStorage.getItem('basket'), state.products);
function saveBasket(items) { localStorage.setItem('basket', JSON.stringify(items.map(({ p, qty }) => ({ id: p.id, name: p.name, size: p.size, qty })))); countBasket(); }
function countBasket() { const n = basket().length; $('#inbasket').textContent = n; $('#inbasket').hidden = !n; }
const fullName = (p) => `${p.name} ${p.size}`.trim();
function basketButton(p) {
  const has = () => basket().some((x) => x.p.id === p.id), text = () => has() ? 'In basket' : 'Add to basket';
  const b = h('button', { onclick: () => { if (has()) return go('basket'); saveBasket([...basket(), { p, qty: 1 }]); b.textContent = text(); toast(`${fullName(p)} added to your basket.`); } }, text());
  return b;
}
function basketPage() {
  const out = h('div', { 'aria-live': 'polite' }), count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const link = (l, text) => h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, text);
  const signs = (l) => [l.stale ? tag('Out of date', 'warn') : null, l.risk.level === 'caution' ? tag('Check carefully', 'warn') : null];
  const row = (x) => h('tr', {}, h('td', { className: 'wide' }, h('strong', {}, fullName(x.p)), x.qty > 1 ? ` × ${x.qty}` : '', h('div', { className: 'small soft' }, `${x.l.platform}, ${x.l.seller ?? 'seller unknown'}`), signs(x.l),
      x.rival ? h('div', { className: 'small' }, `${x.rival.l.seller ?? 'Another seller'} on ${x.rival.l.platform} has it at ${rm(x.rival.goods)}. It costs less if shipping is under ${rm(x.rival.limit)}. `, link(x.rival.l, 'Check shipping')) : null),
    h('td', { className: 'num', 'data-label': 'Items' }, rm(x.goods)), h('td', { className: 'num', 'data-label': 'Shipping' }, x.shipping === 0 ? 'Free' : rm(x.shipping)),
    h('td', { className: 'num', 'data-label': 'Total' }, x.total == null ? h('span', { className: 'small' }, 'Cannot confirm') : h('strong', {}, rm(x.total))), h('td', { className: 'wide' }, shop(x.l)));
  const table = (lines) => h('div', { className: 'scroll' }, h('table', { className: 'compare' }, h('thead', {}, h('tr', {}, h('th', {}, 'Product'), ['Items', 'Shipping', 'Total'].map((t) => h('th', { className: 'num' }, t)), h('th', {}, ''))), h('tbody', {}, lines.map(row))));
  const verdictOf = (s, best, n) => {
    if (!s.lines.length) return ['Not available', 'None of these products has a confirmed listing here.'];
    if (s.missing.length) return [null, `Cannot buy everything here. Missing: ${s.missing.map((x) => fullName(x.p)).join(', ')}.`];
    if (s.room != null) return [null, s.room > 0 ? `Could be cheaper than ${rm(best.total)}, if the unknown shipping for ${count(s.unknown.length, 'product')} adds up to less than ${rm(s.room)}.` : `Not cheaper than ${rm(best.total)}, even with free shipping.`];
    if (s.total == null) return [null, 'The total cannot be confirmed until you add the shipping fees.'];
    if (s.difference == null) return [null, 'Every shipping fee is known.'];
    return [null, s.difference === 0 ? (n > 1 ? 'Same total as the cheapest way.' : 'This is the cheapest way.') : s.difference > 0 ? `${rm(s.difference)} more than the cheapest way.` : `${rm(-s.difference)} less, but it uses a listing that is out of date or needs checking.`];
  };
  const draw = () => {
    const items = basket();
    if (!items.length) return out.replaceChildren(h('section', { className: 'card' }, h('h2', {}, 'Your basket is empty'), h('p', {}, 'Tick the products you want above. The cheapest way to buy them all will show here.')));
    const { best, single } = planBasket(items, PLATFORMS), used = [...new Set(best.lines.map((x) => x.l.platform))];
    out.replaceChildren(h('section', { className: 'card' }, h('h2', {}, best.total == null ? 'Best plan so far' : 'Cheapest confirmed way to buy'),
      best.lines.length ? h('div', { className: `best ${best.total == null ? 'none' : ''}` }, h('div', { className: 'price' }, best.total == null ? `${rm(best.known)} so far` : rm(best.total)),
        h('div', { className: 'small' }, `${count(items.length, 'product')}. ${used.length === 1 ? `Buy everything on ${used[0]}` : `Split across ${used.join(' and ')}`}, from ${count(new Set(best.lines.map((x) => `${x.l.platform} ${x.l.seller ?? x.l.id}`)).size, 'seller')}.`),
        best.unknown.length ? h('div', { className: 'small' }, `Shipping is unknown for ${best.unknown.map((x) => fullName(x.p)).join(', ')}, so it is not included.`) : null) : null,
      best.missing.length ? h('p', { className: 'small' }, tag('Not included', 'warn'), `${best.missing.map((x) => fullName(x.p)).join(', ')}: no confirmed listing is saved.`) : null,
      best.lines.length ? table(best.lines) : null),
    h('section', { className: 'card' }, h('h2', {}, 'Buy everything on one platform'), h('div', { className: 'onestop' }, single.map((s) => {
      const [head, why] = verdictOf(s, best, items.length);
      return h('div', {}, h('h3', {}, s.platform), h('div', { className: 'sum' }, head ?? (s.total != null ? rm(s.total) : `${rm(s.known)}${s.unknown.length ? ' + shipping' : ''}`)), h('p', { className: 'small' }, why),
        s.lines.length ? h('details', {}, h('summary', {}, `Show ${count(s.lines.length, 'listing')}`), h('ul', { className: 'small' }, s.lines.map((x) => h('li', {}, link(x.l, fullName(x.p)), `, ${x.l.seller ?? 'seller unknown'}: ${rm(x.goods)}${x.shipping == null ? ' + unknown shipping' : x.shipping ? ` + ${rm(x.shipping)} shipping` : ', free shipping'}`, ' ', signs(x.l))))) : null);
    })), h('p', { className: 'small soft' }, 'Shipping is added once per product. A seller may charge less when you buy several products together, or more for a large quantity, so check the final total on the platform. Listings without warning signs are used first.')));
  };
  const line = (p) => {
    const now = basket().find((x) => x.p.id === p.id);
    const qty = h('input', { type: 'number', min: 1, max: 99, value: now?.qty ?? 1, disabled: !now, 'aria-label': `Quantity of ${fullName(p)}` }), tick = h('input', { type: 'checkbox', checked: !!now });
    const save = () => { qty.disabled = !tick.checked; saveBasket([...basket().filter((x) => x.p.id !== p.id), ...(tick.checked ? [{ p, qty: cleanQty(qty.value) }] : [])]); draw(); };
    tick.addEventListener('change', save); qty.addEventListener('change', () => { qty.value = cleanQty(qty.value); save(); });
    return h('div', { className: 'choose' }, h('label', { className: 'tick' }, tick, fullName(p)), qty);
  };
  if (!state.products.length) return h('section', { className: 'card' }, h('h1', {}, 'Smart basket'), h('p', {}, 'Add some products first, then pick the ones you want to buy together.'), h('button', { className: 'main', onclick: () => go('add') }, 'Add prices'));
  draw();
  return [h('section', { className: 'card' }, h('div', { className: 'row between' }, h('div', {}, h('h1', {}, 'Smart basket'), h('p', {}, 'Tick what you want to buy and set the quantity.')), h('button', { onclick: () => { saveBasket([]); show(); } }, 'Clear basket')),
    h('div', { className: 'chooser' }, state.products.map(line))), out];
}
// A practice sign-up. It contacts no provider, asks for no email or password, and keeps only a nickname in this browser.
const PROVIDERS = ['Google', 'Microsoft', 'Facebook', 'email'];
function demoUser() {
  try { const u = JSON.parse(localStorage.getItem('demoUser')); return u && typeof u.name === 'string' && u.name.trim() && PROVIDERS.includes(u.via) ? { name: u.name.trim().slice(0, 30), via: u.via } : null; } catch { return null; }
}
function facts() {
  const deals = currentDeals(), real = deals.filter((d) => d.v.rank === 0).sort((a, b) => b.percent - a.percent)[0], list = [];
  const number = state.products.reduce((n, p) => n + p.listings.length, 0), one = (big, text) => list.push(h('li', {}, h('strong', {}, big), h('span', {}, text)));
  if (real) one(demo ? `${real.percent}% off` : `Save ${real.percent}% today`, demo ? `${fullName(real.p)} was ${rm(itemPrice(real.l))} on ${real.l.platform} when these sample prices were read.` : `Get ${fullName(real.p)} for just ${rm(itemPrice(real.l))} on ${real.l.platform}. It’s our top real deal.`);
  // Compares current listings of the same product only, and leaves out any with warning signs.
  const gaps = state.products.map((p) => { const x = p.listings.filter((l) => l.match === 'exact' && !l.stale && l.risk.level === 'none').map(itemPrice); return x.length > 1 ? { p, low: Math.min(...x), high: Math.max(...x) } : null; }).filter((x) => x && x.high > x.low).sort((a, b) => (b.high - b.low) - (a.high - a.low));
  if (gaps[0]) one(`${rm(gaps[0].high - gaps[0].low)} price gap`, `Same ${fullName(gaps[0].p)}, different sellers. Don’t pay the higher price. (Before shipping.)`);
  const unproven = deals.filter((d) => d.v.rank > 0).length;
  if (unproven) one(`${unproven} of ${deals.length} sales`, 'May not be the lowest price. We help you spot the real deals.');
  if (number) one(`${number} listings checked`, `We look for warning signs across ${state.products.length} product${state.products.length === 1 ? '' : 's'}, so you can shop with more confidence.`);
  if (!list.length) one('3 platforms', 'Compare Shopee, Lazada and TikTok Shop by full cost, including shipping.');
  return h('ul', { className: 'facts' }, list);
}
function signupPage() {
  const user = demoUser(), box = h('div', { className: 'joinbox' }), note = () => h('div', { className: 'demo' }, h('strong', {}, 'DEMO SIGN-UP'), h('span', {}, 'No real account is created.'));
  const pick = () => box.replaceChildren(note(), h('h1', {}, 'Create your account'), h('p', { className: 'soft' }, 'Start comparing in two quick steps.'),
    ...PROVIDERS.map((name) => h('button', { className: 'provider', onclick: () => nickname(name) }, h('span', { 'aria-hidden': 'true' }, name === 'email' ? '@' : name[0]), `Continue with ${name}`)),
    h('p', { className: 'small soft' }, 'Nothing is sent to Google, Microsoft or Facebook. You never need a password here.'));
  const nickname = (via) => {
    const name = h('input', { maxLength: 30, autocomplete: 'off', placeholder: 'e.g. Smart Shopper' }), error = h('p', { className: 'small wrong', role: 'alert' });
    const join = (e) => {
      e.preventDefault(); const value = name.value.trim();
      if (!value) { error.textContent = 'Enter a nickname.'; return name.focus(); }
      if (value.includes('@')) { error.textContent = 'Use a nickname, not an email address.'; return name.focus(); }
      localStorage.setItem('demoUser', JSON.stringify({ name: value, via })); go('compare'); toast(`Welcome, ${value}!`);
    };
    box.replaceChildren(note(), h('form', { onsubmit: join }, h('h1', {}, demo ? 'Pick a nickname' : `Continue with ${via} (demo)`), h('p', { className: 'small' }, via === 'email' ? 'This demo does not need your email address or a password. Just pick a nickname.' : `This is not connected to ${via}, so it does not need your ${via} email or password. Just pick a nickname.`),
      h('label', {}, 'Nickname', name), error, h('div', { className: 'row' }, demo ? null : h('button', { type: 'button', onclick: pick }, 'Back'), h('button', { className: 'main' }, demo ? 'Start the demo' : 'Create demo account'))));
    name.focus();
  };
  if (user) box.replaceChildren(note(), h('h1', {}, `Hi, ${user.name}`), demo ? null : h('p', {}, `You signed up with ${user.via} (demo).`), h('p', { className: 'small soft' }, 'Signing out removes your nickname from this browser. Your products, prices and billing information stay.'),
    h('div', { className: 'row' }, h('button', { className: 'main', onclick: () => go('deals') }, demo ? 'See sample deals' : 'See today’s deals'), h('button', { onclick: () => { localStorage.removeItem('demoUser'); go('signup'); toast('You are signed out.'); } }, 'Sign out')));
  else demo ? nickname('email') : pick();
  return h('section', { className: 'join' }, h('div', { className: 'pitch' }, h('h2', {}, 'Stop overpaying. Start shopping smarter.'), h('p', {}, 'Compare Shopee, Lazada and TikTok Shop before you spend a single ringgit.'), facts(), h('p', { className: 'cta' }, 'Free to use. No password. Just pick a nickname and find your next deal.')), box);
}
function summary(r) {
  return h('div', {}, h('p', {}, `${r.added} new, ${r.updated} updated, ${r.duplicates} already saved, ${r.skipped} skipped.`),
    h('div', { className: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Line', 'Platform', 'Listing', 'Price', 'Result', 'Details'].map((t) => h('th', {}, t)))),
      h('tbody', {}, r.lines.map((l) => h('tr', {}, h('td', {}, l.line), h('td', {}, l.platform), h('td', {}, l.title), h('td', { className: 'num' }, rm(l.price)),
        h('td', {}, tag({ new: 'New', updated: 'Updated', duplicate: 'Already saved', skipped: 'Skipped' }[l.result], l.result === 'skipped' ? 'bad' : l.result === 'duplicate' ? '' : 'good')), h('td', { className: 'small' }, [...l.errors, ...l.warnings].join(' '))))))));
}
const FIELDS = [['platform', 'Platform'], ['product_name', 'Product name', 'Use the same name for every platform'], ['variant_or_size', 'Size or variant', 'Example: 1kg'], ['price_myr', 'Price (RM)'],
  ['original_price_myr', 'Original price (RM)'], ['voucher_myr', 'Voucher saving (RM)', 'Enter 0 if there is none'], ['shipping_myr', 'Shipping fee (RM)', 'Enter 0 if it is free'], ['rating', 'Rating out of 5'], ['review_count', 'Number of reviews'],
  ['review_highlights', 'What buyers mention', 'Example: Packaged well (83); Arrived early (57)'], ['seller_name', 'Seller'], ['product_url', 'Product link'], ['listing_title', 'Title on the platform', 'Helps to spot a different size']];
function addPage() {
  const out = h('div'), outRow = h('div'), file = h('input', { type: 'file', accept: '.csv,text/csv' });
  const form = h('div', { className: 'fields' }, FIELDS.map(([name, label, hint]) => h('label', {}, label, name === 'platform'
    ? h('select', { name }, ['Shopee', 'Lazada', 'TikTok Shop'].map((x) => h('option', {}, x))) : h('input', { name }), hint ? h('small', {}, hint) : null)));
  const preview = (box, checkPath, savePath, data) => async () => {
    const r = await post(checkPath, data); const saving = r.added + r.updated;
    box.replaceChildren(h('h3', {}, 'Check before saving'), summary(r), saving ? h('button', { className: 'main', onclick: act(async () => { const done = await post(savePath, data); await refresh(); return done; },
      (d) => `Saved ${d.added + d.updated}. ${d.alerts.length} new alert${d.alerts.length === 1 ? '' : 's'}.`) }, `Save ${saving} price${saving === 1 ? '' : 's'}`) : h('p', {}, 'There is nothing new to save.'));
  };
  return [h('p', {}, h('button', { onclick: () => go('settings') }, 'Back to Settings')), h('section', { className: 'card' }, h('h1', {}, 'Import a CSV file'), h('p', {}, 'Nothing is saved until you check the preview. ', h('a', { href: '/template.csv' }, 'Download the template')),
    h('div', { className: 'row' }, h('label', {}, 'CSV file', file), h('button', { className: 'main', onclick: act(async () => { if (!file.files[0]) throw new Error('Choose a CSV file first.'); await preview(out, '/api/preview', '/api/import', { csv: await file.files[0].text() })(); }) }, 'Preview')), out),
  h('section', { className: 'card' }, h('h1', {}, 'Add or update one listing'), h('p', {}, 'Leave a box blank if you do not know the answer. To update a price, use the same product name, size and link. The time is saved as now.'), form,
    h('button', { className: 'main', onclick: act(async () => {
      const row = Object.fromEntries([...form.querySelectorAll('[name]')].map((i) => [i.name, i.value])); row.checked_at = new Date().toISOString().slice(0, 19) + 'Z';
      await preview(outRow, '/api/row-preview', '/api/row', { row })();
    }) }, 'Preview'), outRow)];
}
function alertsPage() {
  const unread = state.alerts.some((a) => !a.read_at), names = { drop: 'Price drop', target: 'Target reached', promo: 'Sale or voucher' };
  return h('section', { className: 'card' }, h('div', { className: 'row between' }, h('h1', {}, 'Alerts'), unread ? h('button', { onclick: act(async () => { await post('/api/alerts-read'); await refresh(); }) }, 'Mark all as read') : null),
    state.alerts.length ? state.alerts.map((a) => h('div', { className: `alert ${a.read_at ? 'read' : ''}` }, h('div', {}, tag(names[a.kind], a.read_at ? '' : 'good'), h('strong', {}, `${a.product} ${a.size} on ${a.platform}`)),
      h('div', {}, a.message), h('div', { className: 'small soft' }, when(a.created_at)), h('p', {}, shop(a))))
      : h('p', {}, `No alerts yet. You will see one here when a price drops ${state.settings.drop_percent}% or more, a total reaches your target, or an item has a sale or voucher.`));
}
function billingCard() {
  const b = state.billing ?? {}, missing = missingBilling(), name = h('input', { id: 'bill-name', value: b.name ?? '', autocomplete: 'name', maxLength: 100 }), address = h('textarea', { id: 'bill-address', rows: 3, value: b.address ?? '', autocomplete: 'street-address', maxLength: 300 });
  const phone = h('input', { id: 'bill-phone', type: 'tel', value: b.phone ?? '', autocomplete: 'tel', placeholder: 'e.g. 012-345 6789' }), email = h('input', { id: 'bill-email', type: 'email', value: b.email ?? '', autocomplete: 'email', placeholder: 'e.g. name@example.com' });
  return h('section', { className: 'card' }, h('h1', {}, 'Billing information'), h('p', {}, 'Shown as “Billed to” on your demo invoices. It is saved ' + PLACE + ' only and is never sent to a shop or bank.', demo ? ' Please use made-up details.' : ''),
    missing.length ? h('p', { className: 'small' }, tag('Needed before you can buy', 'warn'), missing.map((k) => BILLING[k]).join(', ')) : h('p', { className: 'small' }, tag('Complete', 'good'), 'You are ready to buy.'),
    h('div', { className: 'fields billing' }, h('label', {}, 'Name', name), h('label', {}, 'Phone number', phone), h('label', {}, 'Email address', email), h('label', { className: 'long' }, 'Address', address)),
    h('div', { className: 'row' }, h('button', { className: 'main', onclick: act(async () => { await post('/api/billing', { name: name.value, address: address.value, phone: phone.value, email: email.value }); await refresh(); resumeBuy(); }, () => missingBilling().length ? `Saved. Still needed before you can buy: ${missingBilling().map((k) => BILLING[k].toLowerCase()).join(', ')}.` : 'Billing information saved.') }, 'Save billing information'),
      demo ? h('button', { onclick: () => { name.value = 'Demo Customer'; phone.value = '012-345 6789'; email.value = 'name@example.com'; address.value = '1 Demo Street\n50000 Kuala Lumpur'; } }, 'Fill in sample details') : null,
      state.billing ? h('button', { className: 'danger', onclick: async () => { if (await ask('Delete billing information?', 'This permanently deletes your saved name, address, phone number and email address from SmartShop AI.', 'Delete')) act(async () => { await post('/api/billing-delete'); await refresh(); }, 'Billing information deleted.')(); } }, 'Delete') : null),
    b.saved_at ? h('p', { className: 'small soft saved' }, `Last saved ${when(b.saved_at)}.`) : null);
}
function lastCheck() {
  const r = state.lastRun, s = r?.summary;
  return r ? `Last check: ${when(r.started_at)}. ${s?.error ? `It failed: ${s.error}` : s ? `${s.listings} listings, ${s.outOfDate} out of date, ${s.alerts} new alert${s.alerts === 1 ? '' : 's'}.` : 'It is still running.'}` : 'No check has run yet.';
}
// Picks up alerts found by the automatic check without a page refresh, and without disturbing anything being typed.
async function watchAlerts() {
  if (!state) return;
  let fresh; try { const r = await fetch('/api/state'); if (!r.ok) return; fresh = await r.json(); } catch { return; }
  const newest = state.alerts[0]?.id ?? 0, added = fresh.alerts.filter((a) => a.id > newest && !a.read_at);
  state = fresh;
  const n = state.alerts.filter((a) => !a.read_at).length; $('#unread').textContent = n; $('#unread').hidden = !n;
  if ($('#lastcheck')) $('#lastcheck').textContent = lastCheck();
  if (added.length && demoUser()) { toast(added.length === 1 ? `New alert: ${added[0].product} on ${added[0].platform}. ${added[0].message}` : `${added.length} new alerts. Open Alerts to see them.`); if (tab === 'alerts') show(); }
}
if (!demo) setInterval(watchAlerts, 30_000);
function settingsPage() {
  if (demo) return [billingCard(), h('section', { className: 'card' }, h('h1', {}, 'About this demo'), h('p', {}, 'The prices are samples and do not update. Seller names are replaced, and the shop links open a search page. Adding prices, budgets, automatic alert checks and Windows pop-ups need the full app.'),
    h('div', { className: 'row' }, h('a', { className: 'button main', href: demo.source, target: '_blank', rel: 'noopener noreferrer' }, 'Get the full app'), h('button', { onclick: () => { demo.reset(); location.reload(); } }, 'Reset this demo'))),
    h('section', { className: 'card' }, h('h1', {}, 'Install on your phone'), h('p', {}, h('strong', {}, 'Android: '), 'open this page in Chrome, tap the menu (⋮), then Install app or Add to Home screen.'), h('p', {}, h('strong', {}, 'iPhone: '), 'open this page in Safari, tap Share, then Add to Home Screen.'), h('p', { className: 'small soft' }, 'After the first visit it also opens without internet. Shop links still need a connection.'))];
  const drop = h('input', { type: 'number', min: 1, max: 90, value: state.settings.drop_percent }), stale = h('input', { type: 'number', min: 1, max: 30, value: state.settings.stale_days });
  const every = h('input', { type: 'number', min: 0, max: 60, value: state.settings.check_minutes });
  const pop = h('select', {}, h('option', { value: '1' }, 'On'), h('option', { value: '0' }, 'Off')); pop.value = String(state.settings.popups);
  return [billingCard(), h('section', { className: 'card' }, h('h1', {}, 'Prices'), h('p', {}, 'Add a new product, update a price or import a CSV file.'), h('button', { className: 'main', onclick: () => go('add') }, 'Add prices')),
  h('section', { className: 'card' }, h('h1', {}, 'Automatic checks'), h('p', {}, state.settings.check_minutes ? `SmartShop AI looks for new alerts every ${state.settings.check_minutes} minute${state.settings.check_minutes === 1 ? '' : 's'} while it is open.` : 'The repeated alert check is off.', ' It also runs once a day from 8:00 AM Malaysia time, or through the Windows schedule in the guide. Each check imports CSV files from the inbox folder. It does not fetch prices from the platforms.'),
    h('p', { id: 'lastcheck' }, lastCheck()),
    state.lastFiles.length ? [h('p', { className: 'small' }, 'Last files imported from the inbox:'), h('ul', { className: 'small' }, state.lastFiles.map((f) => h('li', {}, `${f.name}: ${f.detail}`)))] : null,
    h('button', { className: 'main', onclick: act(async () => { const x = await post('/api/check'); await refresh(); return x; }, (x) => `Check finished. ${x.alerts} new alerts.`) }, 'Check now')),
  h('section', { className: 'card' }, h('h1', {}, 'Alert rules'), h('div', { className: 'row' }, h('label', {}, 'Alert when a price drops by (%)', drop), h('label', {}, 'Mark prices out of date after (days)', stale), h('label', {}, 'Check for alerts every (minutes, 0 = off)', every), h('label', {}, 'Windows pop-ups', pop),
    h('button', { onclick: act(async () => { await post('/api/settings', { drop_percent: Number(drop.value), stale_days: Number(stale.value), popups: Number(pop.value), check_minutes: every.value.trim() === '' ? -1 : Number(every.value) }); await refresh(); }, 'Settings saved.') }, 'Save'),
    h('button', { onclick: act(() => post('/api/popup-test'), (x) => x === 'SENT' ? 'Test sent to Windows. If you do not see it, check the notification centre (Windows key + N).'
      : x.startsWith('BLOCKED') ? 'Windows is blocking it. Turn on notifications in Windows Settings > System > Notifications.' : 'The pop-up could not be sent. See the SmartShop AI window for details.') }, 'Send a test pop-up'))),
  h('section', { className: 'card' }, h('h1', {}, 'Your data'), h('p', {}, 'Everything is stored in the data folder on this PC.'), h('a', { className: 'button', href: '/export.csv' }, 'Export all prices'))];
}
function show() {
  countBasket();
  const user = demoUser();
  // Start page first: without a demo sign-up, only the sign-up page shows. This is not a security lock.
  if (!user) tab = 'signup'; document.body.classList.toggle('start', !user);
  $('#account').textContent = user ? `Hi, ${user.name}` : 'Sign up';
  const n = state.alerts.filter((a) => !a.read_at).length; $('#unread').textContent = n; $('#unread').hidden = !n;
  for (const b of document.querySelectorAll('nav button')) b.dataset.tab === (tab === 'add' ? 'settings' : tab) ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  const page = { signup: signupPage, basket: basketPage, deals: dealsPage, alerts: alertsPage, add: addPage, settings: settingsPage, compare: () => state.products.length ? [alertBanner(), state.products.length > 1 ? jumpList() : [], state.products.map(product)].flat()
    : h('section', { className: 'card' }, h('h1', {}, 'Compare your first product'), h('p', {}, 'Add prices from Shopee, Lazada and TikTok Shop to see which offer is the best value.'), h('button', { className: 'main', onclick: () => go('add') }, 'Add prices')) }[tab]();
  $('#main').replaceChildren(...[page].flat());
}
// Searches saved products as you type. For anything else, it links to the shops' own search pages.
function search() {
  const d = $('#find'), list = h('div', { 'aria-live': 'polite' }), box = h('input', { type: 'search', placeholder: 'e.g. Milo', autocomplete: 'off' });
  const open = (p) => { d.close(); go('compare'); $(`#product-${p.id}`).scrollIntoView(); };
  const matches = () => {
    const words = box.value.toLowerCase().split(/\s+/).filter(Boolean);
    return state.products.filter((p) => { const text = [p.name, p.size, ...p.listings.filter((l) => l.match !== 'different').flatMap((l) => [l.title, l.seller])].join(' ').toLowerCase(); return words.every((w) => text.includes(w)); });
  };
  const update = () => {
    const q = box.value.trim(), found = matches(), link = (name, url) => h('a', { className: 'button', href: url, target: '_blank', rel: 'noopener noreferrer' }, name);
    list.replaceChildren(h('h3', {}, 'Your saved products'), ...found.map((p) => {
      const best = p.listings.find((l) => l.id === p.bestId);
      return h('button', { type: 'button', className: 'found', onclick: () => open(p) }, `${p.name} ${p.size}`.trim(), h('small', {}, best ? `Best value: ${rm(best.total)} on ${best.platform}` : 'No recommendation yet'));
    }), ...(found.length ? [] : [h('p', { className: 'small' }, q ? `No saved product matches “${q}”.` : 'No products saved yet.')]),
    ...(q ? [h('h3', {}, `Look for “${q}” online`), h('div', { className: 'row' }, link('Shopee', `https://shopee.com.my/search?keyword=${encodeURIComponent(q)}`), link('Lazada', `https://www.lazada.com.my/catalog/?q=${encodeURIComponent(q)}`),
      link('BigGo (all shops)', `https://my.biggo.com/s/${encodeURIComponent(q)}/`)),
    demo ? h('p', { className: 'small soft' }, 'These open in a new tab.') : h('p', { className: 'small soft' }, 'These open in a new tab. Found a good price? ', h('button', { type: 'button', className: 'small', onclick: () => { d.close(); go('add'); $('[name=product_name]').value = q; $('[name=product_name]').focus(); } }, 'Add it to compare'))] : []));
  };
  box.addEventListener('input', update); update();
  d.replaceChildren(h('form', { onsubmit: (e) => { e.preventDefault(); const [first] = matches(); if (box.value.trim() && first) open(first); } },
    h('div', { className: 'row between' }, h('h2', {}, 'Search products'), h('button', { type: 'button', onclick: () => d.close() }, 'Close')), h('label', {}, 'Product, size or seller', box), h('br'), list));
  d.showModal(); box.focus();
}
$('#account').addEventListener('click', () => { if (state) go('signup'); });
$('#search').addEventListener('click', () => { if (state) search(); });
function go(t) { pendingBuy = null; tab = t; show(); window.scrollTo(0, 0); }
for (const b of document.querySelectorAll('nav button')) b.addEventListener('click', () => { if (state) go(b.dataset.tab); });
refresh().catch(() => { $('#main').textContent = 'SmartShop AI could not load. Close it and start it again.'; });
