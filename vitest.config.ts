import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    // e2e/ holds the real-DB suite (vitest.db.config.ts, RUN_DB_TESTS=1) and
    // the vendor Playwright flow — never part of the default `npm test`.
    exclude: ['**/node_modules/**', '**/tests/e2e/**', 'e2e/**', '**/.next/**'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
