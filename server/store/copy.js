// Carries every Alias and Result of a SQLite store over to PostgreSQL (tenure.online ONLINE-STORE), in one
// transaction. It only adds and may run again. Usage, also inside the image:
//   DATABASE_URL=... node --experimental-sqlite server/store/copy.js <path of the sqlite file>

import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { foldAlias, openPostgres } from './postgres.js';

/** target: an open PostgreSQL store. Returns the counts; throws, and changes nothing, when the stores contradict each other. */
export async function copyStore(path, target) {
  if (!existsSync(path)) throw new Error(`There is no SQLite file ${path}.`);
  const source = new DatabaseSync(path, { readOnly: true });
  try {
    const aliases = source.prepare('SELECT * FROM aliases').all();
    const results = source.prepare('SELECT * FROM results').all();
    return await target.transaction(async (db) => {
      for (const a of aliases) {
        await db.query('INSERT INTO aliases (alias_key, alias, key_hash, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT (alias_key) DO NOTHING', [foldAlias(a.alias), a.alias, a.key_hash, a.created_at]);
        const { rows } = await db.query('SELECT key_hash FROM aliases WHERE alias_key = $1', [foldAlias(a.alias)]);
        if (rows[0].key_hash !== a.key_hash) throw new Error(`The alias ${a.alias} already exists in PostgreSQL with another key. Nothing was copied.`);
      }
      const C = ['outcome', 'loss_reason', 'round_seconds', 'rooms_cleared', 'genuine_allies_destroyed', 'impostor_end', 'seed', 'generator_version', 'version', 'submitted_at'];
      for (const r of results) {
        await db.query(`INSERT INTO results (id, alias_key, alias, ${C.join(', ')}) VALUES ($1, $2, $3, ${C.map((_, i) => `$${i + 4}`).join(', ')}) ON CONFLICT (id) DO NOTHING`, [r.id, foldAlias(r.alias), r.alias, ...C.map((c) => r[c])]);
        const { rows } = await db.query(`SELECT alias_key, ${C.join(', ')} FROM results WHERE id = $1`, [r.id]);
        if (rows[0].alias_key !== foldAlias(r.alias) || C.some((c) => rows[0][c] !== r[c])) throw new Error(`The result ${r.id} already exists in PostgreSQL with other values. Nothing was copied.`);
      }
      return { aliases: aliases.length, results: results.length };
    });
  } finally {
    source.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2];
  if (!path || !process.env.DATABASE_URL) {
    console.error('Usage: DATABASE_URL=... node --experimental-sqlite server/store/copy.js <sqlite file>');
    process.exit(2);
  }
  const target = openPostgres(process.env.DATABASE_URL);
  const late = setTimeout(() => {
    console.error('The database is not reached within 30 s.');
    process.exit(1);
  }, 30000);
  await target.whenReady;
  clearTimeout(late);
  try {
    const n = await copyStore(path, target);
    console.log(`Carried over: ${n.aliases} aliases, ${n.results} results.`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    await target.close();
  }
}
