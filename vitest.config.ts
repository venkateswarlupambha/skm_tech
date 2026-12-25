import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['server/tests/**/*.test.ts'],
    testTimeout: 60000,
    // Seeding a remote Postgres (e.g. Supabase) per suite is slow; run files one at a time.
    hookTimeout: 300000,
    fileParallelism: false,
    pool: 'forks',
  },
});
