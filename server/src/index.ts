import { loadConfig } from './config/env.js';
import { createDatabase } from './db/database.js';
import { seedDatabase } from './db/seed.js';
import { ensureStorageBuckets } from './storage/fileStorage.js';
import { createApp } from './app.js';

const config = loadConfig();
ensureStorageBuckets(config.storageDir);
const db = createDatabase(config.dbPath);
seedDatabase(db, config);

const app = createApp(db, config);

app.listen(config.port, () => {
  console.log(`SKM TECH EMS Server running on http://localhost:${config.port}`);
  console.log(`Database: ${config.dbPath}`);
  console.log(`Private storage: ${config.storageDir}`);
});
