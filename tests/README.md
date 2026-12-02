# Tests

This directory contains the automated test plan for the Obsidian Vault Compiler
plugin. Test creation follows `docs/technical/tests.md`.

Subdirectories:

- `unit/` — pure functions and isolated logic.
- `integration/` — compiler behavior against fixture vaults.
- `fuzz/` — randomised inputs; run with the unit tests.
- `sanity/` — coarse-grained output validation; run with the integration tests.
- `fixtures/` — sample vault data.

Run commands are the `test:unit` and `test:integration` scripts in
`plugin/package.json` (run from `plugin/`); `npm test` runs both.
