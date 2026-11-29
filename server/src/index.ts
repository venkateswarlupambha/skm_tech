import { loadConfig } from './config/env.js';
import { createDatabase, initializeDatabase } from './db/database.js';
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
  await initializeDatabase(db);
  await seedDatabase(db, config);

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
