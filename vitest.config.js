import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@metaverse/hub-sdk': path.join(root, 'tests/hubSdkMock.js'),
    },
  },
  // tests/hubNextSdk.js: an SDK preview outside this folder. Unset, the tests that need it skip themselves.
  server: { fs: { allow: [root, process.env.HUB_SDK_NEXT].filter(Boolean) } },
  test: {
    environment: 'jsdom',
    // A release key exported in the shell must not reach the tests: they cover the localhost fallback.
    env: { VITE_NAKAMA_SERVER_KEY: '' },
    setupFiles: ['./tests/setup.js'],
    include: ['tests/**/*.test.js'],
    testTimeout: 20000,
    hookTimeout: 180000,
  },
});
