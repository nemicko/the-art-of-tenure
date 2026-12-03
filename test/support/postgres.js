// A PostgreSQL store of its own for one test: a fresh schema in the database of TEST_DATABASE_URL,
// dropped when the store is closed. Never the shared database (STORE-LOCAL).
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { openPostgres } from '../../server/store/postgres.js';

export const postgresUrl = process.env.TEST_DATABASE_URL;

async function admin(sql) {
  const client = new pg.Client({ connectionString: postgresUrl });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

export async function testPostgres() {
  const schema = `test_${randomBytes(6).toString('hex')}`;
  await admin(`CREATE SCHEMA ${schema}`);
  const store = openPostgres(postgresUrl, { schema });
  await store.whenReady;
  const close = store.close;
  store.schema = schema;
  store.close = async () => {
    await close();
    await admin(`DROP SCHEMA ${schema} CASCADE`);
  };
  return store;
}
