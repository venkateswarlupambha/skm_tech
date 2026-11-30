import crypto from 'node:crypto';
import pg from 'pg';
import { createDatabase, DB, initializeDatabase } from '../../src/db/database.js';

export async function createTestDatabase(): Promise<{
  db: DB;
  databaseUrl: string;
  cleanup: () => Promise<void>;
}> {
  const baseUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!baseUrl) throw new Error('TEST_DATABASE_URL or DATABASE_URL is required to run tests');

  const schema = `test_${crypto.randomBytes(8).toString('hex')}`;
  const setup = new pg.Client({ connectionString: baseUrl });
  await setup.connect();
  await setup.query(`CREATE SCHEMA ${schema}`);
  await setup.end();

  const url = new URL(baseUrl);
  url.searchParams.set('options', `-csearch_path=${schema}`);
  const databaseUrl = url.toString();
  const db = createDatabase(databaseUrl);
  await initializeDatabase(db);

  return {
    db,
    databaseUrl,
    cleanup: async () => {
      await db.close();
      const client = new pg.Client({ connectionString: baseUrl });
      await client.connect();
      await client.query(`DROP SCHEMA ${schema} CASCADE`);
      await client.end();
    },
  };
}
