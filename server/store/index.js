// The store of Aliases and Results behind one interface (tenure STORE-LOCAL, tenure.online ONLINE-STORE):
// PostgreSQL when, and only when, DATABASE_URL is set, otherwise SQLite.

import { openPostgres } from './postgres.js';
import { openDatabase } from './sqlite.js';

export function openStore({ databaseUrl = process.env.DATABASE_URL, path }) {
  return databaseUrl ? openPostgres(databaseUrl) : openDatabase(path);
}
