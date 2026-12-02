# Tests

This directory contains the automated test plan for the Obsidian Vault Compiler
plugin. Test creation follows `docs/technical/tests.md`.

Subdirectories:

- `unit/` — pure functions and isolated logic.
- `integration/` — compiler behavior against fixture vaults.
- `fuzz/` — randomised inputs; run with the unit tests.
- `sanity/` — coarse-grained output validation; run with the integration tests.
- `tooling/` — the build, release and toolchain checks (US-7.6); run with the
  unit tests.
- `fixtures/` — sample vault data.

The tests run with vitest (`plugin/vitest.config.ts`, 30 s per test, as in
the sibling plugins). From `plugin/`: `npm test` runs `unit/`, `fuzz/` and
`tooling/`; `npm run test:integration` runs `integration/` and `sanity/`.
