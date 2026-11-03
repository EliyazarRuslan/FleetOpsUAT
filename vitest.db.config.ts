import { defineConfig } from 'vitest/config';
import path from 'path';

// Real-database vendor-portal suite (plan Task 5.3). Runs only on demand:
//   RUN_DB_TESTS=1 node_modules/.bin/vitest run -c vitest.db.config.ts
// against the dev DB in .env.local (GBWH03V; PROD is refused by the fixtures).
export default defineConfig({
  test: {
    include: ['e2e/db/**/*.test.ts'],
    setupFiles: ['e2e/db/setup.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 180_000,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
