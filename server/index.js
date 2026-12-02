import { readFileSync } from 'node:fs';
import { createApp } from './app.js';
import { randomBytes } from 'node:crypto';
import { openDatabase } from './db.js';
import { attachOnline } from './net.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const port = Number(process.env.PORT ?? 3000);
const dbPath = process.env.DB_PATH ?? 'data/tenure.sqlite';

// Test mode is switched on only by this variable and is off unless the server is started with it (TEST-MODE).
const testMode = process.env.TENURE_TEST_MODE === '1';
if (testMode) console.warn('TEST MODE is on: rounds can be fixed by a tester and no results are stored.');

const db = openDatabase(dbPath);
const app = createApp({ db, version, testMode });

const roomsData = JSON.parse(readFileSync(new URL('../design/rooms/rooms.json', import.meta.url), 'utf8'));

const server = app.listen(port, () => {
  console.log(`The Art of Tenure ${version} läuft auf http://localhost:${port} (DB: ${dbPath})`);
});

// Online rounds: the game server runs them and stores their Results itself (ONLINE-RESULT).
const online = attachOnline({
  server,
  db,
  roomsData,
  version: process.env.TENURE_VERSION ?? version,
  onResult: (result) => {
    if (!testMode) db.insertResult({ id: `online-${randomBytes(12).toString('hex')}`, ...result });
  },
});

const shutdown = () => {
  online.close();
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
