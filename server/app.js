// HTTP API and static file serving. Separate from index.js so tests can
// start the app on a random port with an in-memory database.

import express from 'express';
import { fileURLToPath } from 'node:url';
import { GENERATOR_VERSION, generateLevel } from '../shared/levelGenerator.js';
import { LEVEL_FORMATS, contentTypeFor, serializeLevel } from '../shared/levelFormat.js';
import { normalizePlayerName, validatePlayerName } from '../shared/playerName.js';
import { isValidSeed, normalizeSeed, randomSeed } from '../shared/rng.js';
import { checkResult, sameResult } from '../shared/resultRules.js';
import { randomBytes } from 'node:crypto';
import { hashKey, keyMatches } from './auth.js';

const clientDir = fileURLToPath(new URL('../client', import.meta.url));
const sharedDir = fileURLToPath(new URL('../shared', import.meta.url));
const roomsFile = fileURLToPath(new URL('../design/rooms/rooms.json', import.meta.url));

export function createApp({ db, version = 'dev', testMode = false }) {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req, res) => {
    // ONLINE-STORE: not ready until the database is reached.
    if (db.ready === false) return res.status(503).json({ ok: false, version, error: 'The database is not reached yet.' });
    res.json({ ok: true, version, generatorVersion: GENERATOR_VERSION });
  });

  // What the browser may offer: test mode is switched on only by the environment of the server (TEST-MODE).
  app.get('/api/config', (_req, res) => res.json({ testMode, online: true }));

  // Nothing that needs the store works before it is reached.
  app.use(['/api/players', '/api/aliases', '/api/results', '/api/leaderboard', '/api/levels'], (_req, res, next) => {
    if (db.ready === false) return res.status(503).json({ error: 'The game server is not ready yet.' });
    next();
  });

  // --- Players (name input) ------------------------------------------------

  app.post('/api/players', async (req, res) => {
    const error = validatePlayerName(req.body?.name);
    if (error) return res.status(400).json({ error });
    const { player, created } = await db.findOrCreatePlayer(normalizePlayerName(req.body.name));
    res.status(created ? 201 : 200).json(player);
  });

  app.get('/api/players/:id', async (req, res) => {
    const id = Number(req.params.id);
    const player = Number.isInteger(id) ? await db.getPlayer(id) : null;
    if (!player) return res.status(404).json({ error: 'Player not found.' });
    res.json(player);
  });

  // --- Aliases and Results (tenure.results) ---------------------------------

  const publicResult = ({ id, ...rest }) => rest; // the leaderboard shows every field except the id

  // RegisterAlias: the browser receives the secret key once; the hash is never returned.
  app.post('/api/aliases', async (req, res) => {
    const alias = normalizePlayerName(req.body?.alias);
    const error = validatePlayerName(alias);
    if (error) return res.status(400).json({ error });
    const key = randomBytes(24).toString('base64url');
    if (!(await db.registerAlias(alias, hashKey(key)))) {
      return res.status(409).json({ error: 'This alias is already taken.' });
    }
    res.status(201).json({ alias, key });
  });

  // SubmitResult: checked, then stored once and never changed.
  app.post('/api/results', async (req, res) => {
    if (testMode) {
      // Rounds of a tester never reach the shared leaderboard.
      return res.status(403).json({ error: 'No results are stored in test mode.', check: 'test-mode' });
    }
    const body = req.body ?? {};
    const player = typeof body.alias === 'string' ? await db.getAlias(normalizePlayerName(body.alias)) : null;
    if (!player || typeof body.key !== 'string' || !keyMatches(body.key, player.keyHash)) {
      return res.status(403).json({ error: 'Alias or key do not match.', check: 'alias-key' });
    }
    if (typeof body.id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(body.id)) {
      return res.status(400).json({ error: 'The result id needs 8 to 64 characters: letters, digits, - or _.', check: 'id' });
    }
    const failed = checkResult(body, { generatorVersion: GENERATOR_VERSION });
    if (failed) return res.status(400).json({ error: failed.message, check: failed.check });

    // The same Result again (a retry after a lost answer) stores nothing new.
    const answerKnown = async (known) => {
      if (known.alias.toLowerCase() === player.alias.toLowerCase() && sameResult(known, body)) {
        return res.status(200).json({ result: publicResult(known), place: await placeOf(db, body.id) });
      }
      return res.status(409).json({ error: 'This result id is already used.', check: 'submit-once' });
    };
    const known = await db.getResult(body.id);
    if (known) return answerKnown(known);
    let stored;
    try {
      stored = await db.insertResult({ ...body, alias: player.alias });
    } catch (err) {
      const first = await db.getResult(body.id); // another request with this id was faster
      if (first) return answerKnown(first);
      throw err;
    }
    res.status(201).json({ result: publicResult(stored), place: await placeOf(db, body.id) });
  });

  app.get('/api/leaderboard', async (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    res.json({ results: (await db.leaderboard(limit)).map(publicResult) });
  });

  // --- Levels ---------------------------------------------------------------

  /** Loads a level from the database, or generates and stores it. */
  const loadOrGenerate = async (seed) => {
    const stored = await db.getLevel(seed, GENERATOR_VERSION);
    if (stored) return stored;
    const level = generateLevel(seed);
    await db.saveLevel(level);
    return level;
  };

  app.get('/api/levels', async (_req, res) => {
    res.json(await db.listLevels());
  });

  // Body: { seed?: string }. Without a seed a random one is chosen.
  app.post('/api/levels', async (req, res) => {
    const raw = req.body?.seed;
    const seed = raw === undefined || raw === null || raw === '' ? randomSeed() : raw;
    if (!isValidSeed(seed)) return res.status(400).json({ error: seedError(seed) });
    res.status(201).json(await loadOrGenerate(normalizeSeed(seed)));
  });

  // ?format=json (default) or ?format=xml; ?download=1 to save as a file.
  app.get('/api/levels/:seed', async (req, res) => {
    const { seed } = req.params;
    if (!isValidSeed(seed)) return res.status(400).json({ error: seedError(seed) });
    const format = String(req.query.format ?? 'json').toLowerCase();
    if (!LEVEL_FORMATS.includes(format)) {
      return res.status(400).json({ error: `Format muss eines von ${LEVEL_FORMATS.join(', ')} sein.` });
    }
    const level = await loadOrGenerate(normalizeSeed(seed));
    res.type(contentTypeFor(format));
    if (req.query.download) {
      res.attachment(`level-${level.seed}-v${level.generatorVersion}.${format}`);
    }
    res.send(serializeLevel(level, format));
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Unbekannter API-Pfad.' }));

  // --- Static client --------------------------------------------------------

  // The map variants of the rooms (tenure.gameplay ROOM-MAPS), one source for the browser and the tests.
  app.get('/rooms.json', (_req, res) => res.type('application/json').sendFile(roomsFile));

  app.use('/shared', express.static(sharedDir));
  app.use(express.static(clientDir));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    console.error(err);
    res.status(500).json({ error: 'Interner Serverfehler.' });
  });

  return app;
}

/** The place of a Result in the leaderboard, starting at 1. */
async function placeOf(db, id) {
  const index = (await db.leaderboard(100000)).findIndex((r) => r.id === id);
  return index + 1;
}

function seedError(seed) {
  try {
    normalizeSeed(seed);
    return null;
  } catch (err) {
    return err.message;
  }
}
