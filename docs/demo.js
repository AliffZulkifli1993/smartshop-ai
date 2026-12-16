// Stands in for the server on the public online demo. Prices come from data.json, which holds sample data only.
// What a visitor enters is kept in their own browser and is never sent anywhere.
const KEY = 'smartshop-demo';
const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const save = (change) => localStorage.setItem(KEY, JSON.stringify({ ...load(), ...change }));
let data;

const actions = {
  '/api/billing'(b) {
    const clean = (v) => String(v ?? '').trim().slice(0, 300) || null;
    const billing = { name: clean(b.name), address: clean(b.address), phone: clean(b.phone), email: clean(b.email) };
    if (!Object.values(billing).some(Boolean)) throw new Error('Enter at least one billing detail.');
    save({ billing: { ...billing, saved_at: new Date().toISOString() } });
  },
  '/api/billing-delete'() { save({ billing: null }); },
  '/api/alerts-read'() { save({ read: new Date().toISOString() }); },
};

globalThis.smartshopDemo = {
  source: 'https://github.com/AliffZulkifli1993/smartshop-ai',
  async state() {
    if (!data) { const r = await fetch('data.json'); if (!r.ok) throw new Error('The sample data could not load.'); data = await r.json(); }
    const mine = load();
    return { ...data, billing: mine.billing ?? null, alerts: data.alerts.map((a) => ({ ...a, read_at: mine.read ?? null })) };
  },
  async post(path, body) {
    if (!Object.hasOwn(actions, path)) throw new Error('This part needs the full app. You can get it from GitHub.');
    return actions[path](body) ?? null;
  },
  reset() { for (const k of [KEY, 'basket', 'demoUser', 'pay', 'bank']) localStorage.removeItem(k); },
};

// Installing as a phone app. Android offers its own install prompt. iPhone has none, so the steps are shown instead.
const button = document.querySelector('#install'), installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let offer = null;
if (!installed) {
  button.hidden = !apple;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; button.hidden = false; });
  addEventListener('appinstalled', () => { button.hidden = true; });
  button.addEventListener('click', async () => {
    if (!offer) return alert('To install on iPhone or iPad:\n\n1. Tap the Share button in Safari.\n2. Tap Add to Home Screen.\n3. Tap Add.');
    const now = offer; offer = null; button.hidden = true; await now.prompt();
  });
}
navigator.serviceWorker?.register('sw.js').catch(() => {}); // Without it the demo still works, but not offline.
