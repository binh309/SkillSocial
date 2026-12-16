import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  test: {
    environment: 'jsdom',
    pool: 'forks',
    testTimeout: 15000,
    setupFiles: ['./src/test/setup.ts'],
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      reportOnFailure: true,
      all: false,
      include: ['src/utils/validation.ts', 'src/components/**/*.{ts,tsx}'],
      thresholds: {
        'src/utils/validation.ts': {
          statements: 100,
          branches: 100,
          functions: 100,
          lines: 100,
        },
        'src/components/**': {
          statements: 85,
          branches: 85,
        },
      },
    },
  },
});
