// Turns new alerts into one Windows pop-up.
import { execFile } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'notify.ps1');
const link = `http://127.0.0.1:${Number(process.env.SMARTSHOP_PORT ?? 4791)}`;

export function popupText(alerts) {
  const line = (a) => `${a.product} on ${a.platform}: ${a.message}`;
  const cut = (s, n) => s.length > n ? `${s.slice(0, n - 1)}…` : s;
  if (alerts.length === 1) return { title: 'SmartShop AI: new alert', text: cut(line(alerts[0]), 220) };
  const more = alerts.length - 2;
  return { title: `SmartShop AI: ${alerts.length} new alerts`,
    text: alerts.slice(0, 2).map((a) => cut(line(a), 130)).join('\n') + (more > 0 ? `\nand ${more} more` : '') };
}

// Returns 'SENT', or the reason that Windows did not show it.
export function showPopup({ title, text }) {
  return new Promise((done) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      { windowsHide: true, timeout: 20_000, env: { ...process.env, SMARTSHOP_TITLE: title, SMARTSHOP_TEXT: text, SMARTSHOP_LINK: link } },
      (error, out) => done(String(out).trim() || (error ? `FAILED ${error.message}` : 'FAILED no answer')));
  });
}

export async function popupNewAlerts(store) {
  const alerts = store.takeNewAlerts();
  return alerts.length ? showPopup(popupText(alerts)) : null;
}
