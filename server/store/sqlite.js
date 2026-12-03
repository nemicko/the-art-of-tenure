// The SQLite store, the default (tenure STORE-LOCAL). Node's built-in node:sqlite, no native build step.
// Its functions answer at once, those of postgres.js with promises; callers always await.

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Numbered migrations (tenure STORE-LOCAL): each only adds, so every stored Alias and Result is kept
// and the previously delivered version still works on the migrated database.
const MIGRATIONS = [
  {
    id: 1,
    sql: `
  CREATE TABLE IF NOT EXISTS players (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_seen_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  CREATE TABLE IF NOT EXISTS levels (
    seed              TEXT    NOT NULL,
    generator_version INTEGER NOT NULL,
    width             INTEGER NOT NULL,
    height            INTEGER NOT NULL,
    data              TEXT    NOT NULL, -- level as JSON
    created_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (seed, generator_version)
  );
`,
  },
  {
    id: 2,
    sql: `
  CREATE TABLE IF NOT EXISTS aliases (
    alias      TEXT NOT NULL PRIMARY KEY COLLATE NOCASE,
    key_hash   TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  CREATE TABLE IF NOT EXISTS results (
    id                       TEXT    NOT NULL PRIMARY KEY,
    alias                    TEXT    NOT NULL REFERENCES aliases(alias) COLLATE NOCASE,
    outcome                  TEXT    NOT NULL,
    loss_reason              TEXT,
    round_seconds            REAL    NOT NULL,
    rooms_cleared            INTEGER NOT NULL,
    genuine_allies_destroyed INTEGER NOT NULL,
    impostor_end             TEXT    NOT NULL,
    seed                     TEXT    NOT NULL,
    generator_version        INTEGER NOT NULL,
    version                  TEXT    NOT NULL,
    submitted_at             TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
`,
  },
];

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY)');
  const done = new Set(db.prepare('SELECT id FROM schema_migrations').all().map((r) => r.id));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    db.exec(m.sql);
    db.prepare('INSERT INTO schema_migrations (id) VALUES (?)').run(m.id);
  }
}

const RESULT_COLUMNS = `id, alias, outcome, loss_reason AS lossReason, round_seconds AS roundSeconds,
  rooms_cleared AS roomsCleared, genuine_allies_destroyed AS genuineAlliesDestroyed, impostor_end AS impostorEnd,
  seed, generator_version AS generatorVersion, version, submitted_at AS submittedAt`;

// RESULT-RANK: wins before losses; wins by the shortest round time; losses by the most rooms cleared,
// then the shortest round time; equal entries by the earlier submission, then by the result id.
const RANK_ORDER = `ORDER BY (outcome = 'win') DESC,
  CASE WHEN outcome = 'win' THEN round_seconds END ASC,
  CASE WHEN outcome = 'loss' THEN rooms_cleared END DESC,
  CASE WHEN outcome = 'loss' THEN round_seconds END ASC,
  submitted_at ASC, id ASC`;

export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  migrate(db);

  const stmt = {
    playerByName: db.prepare('SELECT id, name, created_at AS createdAt FROM players WHERE name = ?'),
    playerById: db.prepare('SELECT id, name, created_at AS createdAt FROM players WHERE id = ?'),
    insertPlayer: db.prepare('INSERT INTO players (name) VALUES (?)'),
    touchPlayer: db.prepare(
      "UPDATE players SET last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
    ),
    aliasByName: db.prepare('SELECT alias, key_hash AS keyHash, created_at AS createdAt FROM aliases WHERE alias = ?'),
    insertAlias: db.prepare('INSERT INTO aliases (alias, key_hash) VALUES (?, ?)'),
    resultById: db.prepare(`SELECT ${RESULT_COLUMNS} FROM results WHERE id = ?`),
    insertResult: db.prepare(
      `INSERT INTO results (id, alias, outcome, loss_reason, round_seconds, rooms_cleared, genuine_allies_destroyed,
                            impostor_end, seed, generator_version, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    leaderboard: db.prepare(`SELECT ${RESULT_COLUMNS} FROM results ${RANK_ORDER} LIMIT ?`),
    levelBySeed: db.prepare('SELECT data FROM levels WHERE seed = ? AND generator_version = ?'),
    insertLevel: db.prepare(
      'INSERT OR IGNORE INTO levels (seed, generator_version, width, height, data) VALUES (?, ?, ?, ?, ?)',
    ),
    listLevels: db.prepare(
      `SELECT seed, generator_version AS generatorVersion, width, height, created_at AS createdAt
       FROM levels ORDER BY created_at DESC LIMIT ?`,
    ),
  };

  return {
    /** Returns the existing player with this name (case-insensitive) or creates one. */
    findOrCreatePlayer(name) {
      const existing = stmt.playerByName.get(name);
      if (existing) {
        stmt.touchPlayer.run(existing.id);
        return { player: existing, created: false };
      }
      const { lastInsertRowid } = stmt.insertPlayer.run(name);
      return { player: stmt.playerById.get(Number(lastInsertRowid)), created: true };
    },

    getPlayer(id) {
      return stmt.playerById.get(id) ?? null;
    },

    /** Registers an Alias with the hash of its key. Returns false if the Alias is taken (any letter case). */
    registerAlias(alias, keyHash) {
      try {
        stmt.insertAlias.run(alias, keyHash);
        return true;
      } catch (err) {
        if (/UNIQUE|PRIMARY KEY/i.test(String(err.message))) return false;
        throw err;
      }
    },

    getAlias(alias) {
      return stmt.aliasByName.get(alias) ?? null;
    },

    getResult(id) {
      return stmt.resultById.get(id) ?? null;
    },

    insertResult(r) {
      stmt.insertResult.run(r.id, r.alias, r.outcome, r.lossReason ?? null, r.roundSeconds, r.roomsCleared, r.genuineAlliesDestroyed, r.impostorEnd, r.seed, r.generatorVersion, r.version);
      return stmt.resultById.get(r.id);
    },

    leaderboard(limit = 100) {
      return stmt.leaderboard.all(limit);
    },

    getLevel(seed, generatorVersion) {
      const row = stmt.levelBySeed.get(seed, generatorVersion);
      return row ? JSON.parse(row.data) : null;
    },

    saveLevel(level) {
      stmt.insertLevel.run(
        level.seed,
        level.generatorVersion,
        level.width,
        level.height,
        JSON.stringify(level),
      );
    },

    listLevels(limit = 50) {
      return stmt.listLevels.all(limit);
    },

    close() {
      db.close();
    },
  };
}
