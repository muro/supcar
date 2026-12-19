import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@supcar/shared': path.resolve(__dirname, 'shared/src/index.ts'),
    },
  },
  test: {
    include: ['**/*.test.ts'],
    environment: 'node',
  },
});
