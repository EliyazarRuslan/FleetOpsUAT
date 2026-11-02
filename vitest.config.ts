import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    // .claude/** holds agent worktrees (full repo copies) — never test them here.
    exclude: ['**/node_modules/**', '**/tests/e2e/**', '**/.next/**', '**/.claude/**'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
