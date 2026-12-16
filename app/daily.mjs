// The daily check, for Windows Task Scheduler. It reads CSV files from the inbox and saves alerts. It never buys or sends anything.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './store.mjs';
import { popupNewAlerts } from './notify.mjs';

const dir = process.env.SMARTSHOP_DATA ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
mkdirSync(dir, { recursive: true });
const log = (m) => { const line = `${new Date().toISOString()} ${m}`; console.log(line); appendFileSync(join(dir, 'daily-check.log'), line + '\n'); };
try {
  const store = openStore(dir);
  const s = store.check(true);
  log(s ? `OK ${JSON.stringify(s)}` : 'Already checked today.');
  const popup = await popupNewAlerts(store);
  if (popup) log(`Pop-up: ${popup}`);
  store.close();
} catch (e) { log(`FAILED ${e.message}`); process.exitCode = 1; }
