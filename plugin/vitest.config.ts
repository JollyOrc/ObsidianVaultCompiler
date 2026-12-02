import {defineConfig} from 'vitest/config';

// US-7.6 | AC-7 (#144): vitest runs the tests, as in the sibling plugins.
// The tests live beside `plugin/` in `tests/`, so the root is the repository;
// the scripts name the folders (`vitest run tests/unit …`).
export default defineConfig({
  root: '..',
  cacheDir: 'plugin/node_modules/.vite',
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/fixtures/**', '**/node_modules/**'],
    // Same as Game Card Creator and Obsidian2Typst #182: Vitest's 5 s default
    // times out tests when the machine is busy, which checks the machine, not
    // the product. Speeds a story promises are its own assertions.
    testTimeout: 30_000,
  },
});
