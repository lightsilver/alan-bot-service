import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'src/**/__tests__/**/*.test.ts',
      'dashboard/src/**/__tests__/**/*.test.ts',
      'dashboard/src/**/__tests__/**/*.test.tsx',
    ],
  },
  resolve: {
    alias: {
      '@alan': new URL('./src', import.meta.url).pathname,
      '@': new URL('./dashboard/src', import.meta.url).pathname,
    },
  },
});
