// Works out the cheapest way to buy several products. Money is in whole sen. Unknown shipping is never counted as free.
const sum = (list, pick) => list.reduce((n, x) => n + pick(x), 0);

// Cost of one listing. Shipping and any voucher are counted once per product, not once per piece.
export function lineCost(l, qty) {
  const { price, voucher, shipping } = l.latest, goods = price * qty - (voucher ?? 0);
  return { l, qty, goods, shipping, total: shipping == null ? null : goods + shipping };
}
// Current prices come first, then listings with no warning signs, then the lowest cost.
const tier = (l) => (l.stale ? 2 : 0) + (l.risk.level === 'none' ? 0 : 1);
const usable = (p) => p.listings.filter((l) => l.match === 'exact' && l.risk.level !== 'high');
function choose(p, qty, listings) {
  const lines = listings.map((l) => lineCost(l, qty)).sort((a, b) => tier(a.l) - tier(b.l) || (a.total ?? a.goods) - (b.total ?? b.goods));
  const line = lines.find((x) => x.total != null) ?? lines[0];
  return line ? { p, ...line } : { p, qty, l: null };
}
function plan(lines) {
  const found = lines.filter((x) => x.l), missing = lines.filter((x) => !x.l), unknown = found.filter((x) => x.total == null);
  const known = sum(found, (x) => x.goods + (x.shipping ?? 0));
  // total is null unless every product was found and every shipping fee is known.
  return { lines: found, missing, unknown, known, total: found.length && !missing.length && !unknown.length ? known : null };
}
// The cheapest current listing without warning signs whose shipping is unknown, if it could beat this line.
function openRival(line, listings) {
  return line.total == null ? null : listings.filter((l) => l.latest.shipping == null && tier(l) === 0).map((l) => lineCost(l, line.qty))
    .filter((r) => r.goods < line.total).sort((a, b) => a.goods - b.goods)[0] ?? null;
}
export function planBasket(items, platforms) {
  const best = plan(items.map(({ p, qty }) => choose(p, qty, usable(p))));
  for (const x of best.lines) {
    const rival = openRival(x, usable(x.p));
    x.rival = rival ? { l: rival.l, goods: rival.goods, limit: x.total - rival.goods } : null;
  }
  const single = platforms.map((platform) => {
    const here = (p) => usable(p).filter((l) => l.platform === platform);
    let found = plan(items.map(({ p, qty }) => choose(p, qty, here(p))));
    // If some shipping is unknown anyway, show the lowest the whole order could be, so a cheaper listing is not missed.
    if (found.unknown.length) found = plan([...found.lines.map((x) => ({ ...x, ...openRival(x, here(x.p)) })), ...found.missing]);
    const one = { platform, ...found };
    // difference: how much more (or less) it costs than the best plan. room: what the unknown shipping fees must stay under to be cheaper.
    one.difference = one.total != null && best.total != null ? one.total - best.total : null;
    one.room = one.unknown.length && !one.missing.length && best.total != null ? best.total - one.known : null;
    return one;
  });
  return { best, single };
}
// Reads the saved basket. Anything damaged, deleted or renamed is dropped instead of guessed.
export function readBasket(text, products) {
  let saved; try { saved = JSON.parse(text ?? '[]'); } catch { return []; }
  if (!Array.isArray(saved)) return [];
  return products.flatMap((p) => {
    const s = saved.find((x) => x?.id === p.id && x.name === p.name && x.size === p.size);
    return s ? [{ p, qty: cleanQty(s.qty) }] : [];
  });
}
export const cleanQty = (v) => Math.min(99, Math.max(1, Math.trunc(Number(v)) || 1));
