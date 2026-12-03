// The PostgreSQL store (tenure.online ONLINE-STORE). Same functions as sqlite.js, answered with promises.
// The connection URL comes only from the environment and is never logged (tenure.release NO-SECRETS).

import pg from 'pg';

// Numbered migrations, each only adds (as in sqlite.js). alias_key is the Alias with A-Z folded to a-z,
// exactly the comparison of SQLite's NOCASE, so every store of SQLite can be carried over.
// Times are the same ISO texts as in SQLite, so the leaderboard orders them the same.
const MIGRATIONS = [
  {
    id: 1,
    sql: `
  CREATE TABLE aliases (
    alias_key  TEXT COLLATE "C" NOT NULL PRIMARY KEY,
    alias      TEXT NOT NULL,
    key_hash   TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE results (
    id                       TEXT COLLATE "C" NOT NULL PRIMARY KEY,
    alias_key                TEXT COLLATE "C" NOT NULL REFERENCES aliases(alias_key),
    alias                    TEXT NOT NULL,
    outcome                  TEXT NOT NULL,
    loss_reason              TEXT,
    round_seconds            DOUBLE PRECISION NOT NULL,
    rooms_cleared            INTEGER NOT NULL,
    genuine_allies_destroyed INTEGER NOT NULL,
    impostor_end             TEXT NOT NULL,
    seed                     TEXT NOT NULL,
    generator_version        INTEGER NOT NULL,
    version                  TEXT NOT NULL,
    submitted_at             TEXT COLLATE "C" NOT NULL
  );
  CREATE TABLE players (
    id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name_key   TEXT COLLATE "C" NOT NULL UNIQUE,
    name       TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE levels (
    seed              TEXT COLLATE "C" NOT NULL,
    generator_version INTEGER NOT NULL,
    width             INTEGER NOT NULL,
    height            INTEGER NOT NULL,
    data              TEXT NOT NULL,
    created_at        TEXT NOT NULL,
    PRIMARY KEY (seed, generator_version)
  );
`,
  },
];
const MIGRATION_LOCK = 7236001; // one server migrates at a time
const RETRY_MS = 2000;

const RESULT_COLUMNS = `id, alias, outcome, loss_reason AS "lossReason", round_seconds AS "roundSeconds",
  rooms_cleared AS "roomsCleared", genuine_allies_destroyed AS "genuineAlliesDestroyed", impostor_end AS "impostorEnd",
  seed, generator_version AS "generatorVersion", version, submitted_at AS "submittedAt"`;

// RESULT-RANK, as in sqlite.js.
const RANK_ORDER = `ORDER BY (outcome = 'win') DESC,
  CASE WHEN outcome = 'win' THEN round_seconds END ASC,
  CASE WHEN outcome = 'loss' THEN rooms_cleared END DESC,
  CASE WHEN outcome = 'loss' THEN round_seconds END ASC,
  submitted_at ASC, id ASC`;

export const foldAlias = (alias) => String(alias).replace(/[A-Z]/g, (c) => c.toLowerCase());
const now = () => new Date().toISOString();

async function migrate(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY)');
    const done = new Set((await client.query('SELECT id FROM schema_migrations')).rows.map((r) => r.id));
    for (const m of MIGRATIONS) {
      if (done.has(m.id)) continue;
      await client.query(m.sql);
      await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [m.id]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Opens the store at once; `ready` is false until the database is reached and migrated, tried again
 * until it is. `whenReady` is the promise for that.
 */
export function openPostgres(url, { schema } = {}) {
  const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 5000, ...(schema ? { options: `-c search_path=${schema}` } : {}) });
  pool.on('error', (err) => console.error(`Database connection lost: ${err.code ?? err.name}`)); // the pool opens a new one
  let closed = false;
  let timer = null;
  const one = async (sql, values) => (await pool.query(sql, values)).rows[0] ?? null;

  const store = {
    ready: false,

    /** Returns the existing player with this name (case-insensitive) or creates one. */
    async findOrCreatePlayer(name) {
      const columns = 'id, name, created_at AS "createdAt"';
      const row = await one(`INSERT INTO players (name_key, name, created_at) VALUES ($1, $2, $3) ON CONFLICT (name_key) DO NOTHING RETURNING ${columns}`, [foldAlias(name), name, now()]);
      if (row) return { player: row, created: true };
      return { player: await one(`SELECT ${columns} FROM players WHERE name_key = $1`, [foldAlias(name)]), created: false };
    },

    getPlayer: (id) => one('SELECT id, name, created_at AS "createdAt" FROM players WHERE id = $1', [id]),

    /** Registers an Alias with the hash of its key. Returns false if the Alias is taken (any letter case). */
    async registerAlias(alias, keyHash) {
      const { rowCount } = await pool.query('INSERT INTO aliases (alias_key, alias, key_hash, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT (alias_key) DO NOTHING', [foldAlias(alias), alias, keyHash, now()]);
      return rowCount === 1;
    },

    getAlias: (alias) => one('SELECT alias, key_hash AS "keyHash", created_at AS "createdAt" FROM aliases WHERE alias_key = $1', [foldAlias(alias)]),

    getResult: (id) => one(`SELECT ${RESULT_COLUMNS} FROM results WHERE id = $1`, [id]),

    insertResult: (r) =>
      one(
        `INSERT INTO results (id, alias_key, alias, outcome, loss_reason, round_seconds, rooms_cleared, genuine_allies_destroyed,
                              impostor_end, seed, generator_version, version, submitted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING ${RESULT_COLUMNS}`,
        [r.id, foldAlias(r.alias), r.alias, r.outcome, r.lossReason ?? null, r.roundSeconds, r.roomsCleared, r.genuineAlliesDestroyed, r.impostorEnd, r.seed, r.generatorVersion, r.version, now()],
      ),

    leaderboard: async (limit = 100) => (await pool.query(`SELECT ${RESULT_COLUMNS} FROM results ${RANK_ORDER} LIMIT $1`, [limit])).rows,

    async getLevel(seed, generatorVersion) {
      const row = await one('SELECT data FROM levels WHERE seed = $1 AND generator_version = $2', [seed, generatorVersion]);
      return row ? JSON.parse(row.data) : null;
    },

    async saveLevel(level) {
      await pool.query('INSERT INTO levels (seed, generator_version, width, height, data, created_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING', [level.seed, level.generatorVersion, level.width, level.height, JSON.stringify(level), now()]);
    },

    listLevels: async (limit = 50) =>
      (await pool.query('SELECT seed, generator_version AS "generatorVersion", width, height, created_at AS "createdAt" FROM levels ORDER BY created_at DESC LIMIT $1', [limit])).rows,

    /** Runs fn(client) in one transaction (the copy script). */
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(client);
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async close() {
      closed = true;
      clearTimeout(timer);
      await pool.end();
    },
  };

  store.whenReady = new Promise((resolve) => {
    const attempt = async () => {
      try {
        await migrate(pool);
        store.ready = true;
        resolve(store);
      } catch (err) {
        if (closed) return;
        console.error(`The database is not reached (${err.code ?? err.name}); trying again.`);
        timer = setTimeout(attempt, RETRY_MS);
      }
    };
    attempt();
  });
  return store;
}
