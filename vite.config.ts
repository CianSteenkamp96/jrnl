import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// APP_VERSION: the emulator test makes an "update" with it.
const version =
  process.env.APP_VERSION ??
  JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

export default defineConfig({
  root: 'src',
  build: { outDir: '../dist', emptyOutDir: true, target: 'chrome111' },
  define: { __APP_VERSION__: JSON.stringify(version) },
  test: {
    root: '.',
    include: ['tests/unit/**/*.test.ts'],
    coverage: {
      include: ['src/domain/**', 'src/app/**'],
      thresholds: { lines: 90, functions: 90, branches: 85 },
    },
  },
});
