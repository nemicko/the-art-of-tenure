import { readFileSync } from 'node:fs';
import { createApp } from './app.js';
import { randomBytes } from 'node:crypto';
import { openStore } from './store/index.js';
import { attachOnline } from './net.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const port = Number(process.env.PORT ?? 3000);
const dbPath = process.env.DB_PATH ?? 'data/tenure.sqlite';

// Test mode is switched on only by this variable and is off unless the server is started with it (TEST-MODE).
const testMode = process.env.TENURE_TEST_MODE === '1';
if (testMode) console.warn('TEST MODE is on: rounds can be fixed by a tester and no results are stored.');

const db = openStore({ path: dbPath }); // PostgreSQL when DATABASE_URL is set, else SQLite (ONLINE-STORE)
const app = createApp({ db, version, testMode });

const roomsData = JSON.parse(readFileSync(new URL('../design/rooms/rooms.json', import.meta.url), 'utf8'));

const server = app.listen(port, () => {
  console.log(`The Art of Tenure ${version} runs at http://localhost:${port} (DB: ${process.env.DATABASE_URL ? 'PostgreSQL' : dbPath})`);
});

/** The Result of an online round exists only here, so a store that fails for a moment is tried again. */
async function storeResult(result, attempt = 1) {
  try {
    if (attempt > 1 && (await db.getResult(result.id))) return; // the earlier attempt did arrive
    await db.insertResult(result);
  } catch (err) {
    console.error(`Online result ${result.id} is not stored (attempt ${attempt}): ${err.code ?? err.message}`);
    if (attempt < 6) setTimeout(() => storeResult(result, attempt + 1), 2000 * attempt).unref();
  }
}

// Online rounds: the game server runs them and stores their Results itself (ONLINE-RESULT).
const online = attachOnline({
  server,
  db,
  roomsData,
  version: process.env.TENURE_VERSION ?? version,
  onResult: (result) => {
    if (!testMode) storeResult({ id: `online-${randomBytes(12).toString('hex')}`, ...result });
  },
});

const shutdown = () => {
  online.close();
  server.close(async () => {
    await db.close();
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
