// HTTP API and static file serving. Separate from index.js so tests can
// start the app on a random port with an in-memory database.

import express from 'express';
import { fileURLToPath } from 'node:url';
import { GENERATOR_VERSION, generateLevel } from '../shared/levelGenerator.js';
import { LEVEL_FORMATS, contentTypeFor, serializeLevel } from '../shared/levelFormat.js';
import { normalizePlayerName, validatePlayerName } from '../shared/playerName.js';
import { isValidSeed, normalizeSeed, randomSeed } from '../shared/rng.js';

const clientDir = fileURLToPath(new URL('../client', import.meta.url));
const sharedDir = fileURLToPath(new URL('../shared', import.meta.url));
const roomsFile = fileURLToPath(new URL('../design/rooms/rooms.json', import.meta.url));

export function createApp({ db, version = 'dev' }) {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, version, generatorVersion: GENERATOR_VERSION });
  });

  // --- Players (name input) ------------------------------------------------

  app.post('/api/players', (req, res) => {
    const error = validatePlayerName(req.body?.name);
    if (error) return res.status(400).json({ error });
    const { player, created } = db.findOrCreatePlayer(normalizePlayerName(req.body.name));
    res.status(created ? 201 : 200).json(player);
  });

  app.get('/api/players/:id', (req, res) => {
    const id = Number(req.params.id);
    const player = Number.isInteger(id) ? db.getPlayer(id) : null;
    if (!player) return res.status(404).json({ error: 'Spieler nicht gefunden.' });
    res.json(player);
  });

  // --- Levels ---------------------------------------------------------------

  /** Loads a level from the database, or generates and stores it. */
  const loadOrGenerate = (seed) => {
    const stored = db.getLevel(seed, GENERATOR_VERSION);
    if (stored) return stored;
    const level = generateLevel(seed);
    db.saveLevel(level);
    return level;
  };

  app.get('/api/levels', (_req, res) => {
    res.json(db.listLevels());
  });

  // Body: { seed?: string }. Without a seed a random one is chosen.
  app.post('/api/levels', (req, res) => {
    const raw = req.body?.seed;
    const seed = raw === undefined || raw === null || raw === '' ? randomSeed() : raw;
    if (!isValidSeed(seed)) return res.status(400).json({ error: seedError(seed) });
    res.status(201).json(loadOrGenerate(normalizeSeed(seed)));
  });

  // ?format=json (default) or ?format=xml; ?download=1 to save as a file.
  app.get('/api/levels/:seed', (req, res) => {
    const { seed } = req.params;
    if (!isValidSeed(seed)) return res.status(400).json({ error: seedError(seed) });
    const format = String(req.query.format ?? 'json').toLowerCase();
    if (!LEVEL_FORMATS.includes(format)) {
      return res.status(400).json({ error: `Format muss eines von ${LEVEL_FORMATS.join(', ')} sein.` });
    }
    const level = loadOrGenerate(normalizeSeed(seed));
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
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Ungültiges JSON.' });
    console.error(err);
    res.status(500).json({ error: 'Interner Serverfehler.' });
  });

  return app;
}

function seedError(seed) {
  try {
    normalizeSeed(seed);
    return null;
  } catch (err) {
    return err.message;
  }
}
