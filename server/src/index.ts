import { loadConfig } from './config/env.js';
import { createDatabase, initializeDatabase, checkRlsEnforcement } from './db/database.js';
import { seedDatabase } from './db/seed.js';
import { ensureStorageBuckets } from './storage/fileStorage.js';
import { createApp } from './app.js';

async function main() {
  const config = loadConfig();
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is required (Supabase Postgres connection string)');
  }
  ensureStorageBuckets(config.storageDir);
  const db = createDatabase(config.databaseUrl);
  if (config.migrationDatabaseUrl && config.migrationDatabaseUrl !== config.databaseUrl) {
    // DDL/seed as the owner role; runtime queries as the non-owner app role
    // so Postgres RLS policies are actually enforced (see README).
    const migrationDb = createDatabase(config.migrationDatabaseUrl);
    try {
      await initializeDatabase(migrationDb);
      await seedDatabase(migrationDb, config);
    } finally {
      await migrationDb.close();
    }
  } else {
    await initializeDatabase(db);
    await seedDatabase(db, config);
  }
  await checkRlsEnforcement(db);

  const app = createApp(db, config);

  app.listen(config.port, () => {
    console.log(`SKM TECH EMS Server running on http://localhost:${config.port}`);
    console.log(`Database: Supabase Postgres`);
    console.log(`Private storage: ${config.storageDir}`);
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
