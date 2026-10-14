# Implementation Tickets — Obsidian Vault Compiler

This backlog converts `docs/user-stories/userstories.md` and the technical
documentation into actionable implementation tickets. Ticket IDs mirror user
story IDs where possible.

## Test-first tickets (prioritized above implementation)

### TT-0.1 — Test harness and fixture vault
- **Source:** `docs/technical/tests.md` sections 2, 5, 7
- **Description:** Create unit/integration harness, fake Obsidian APIs, fixture
  vault, cross-reference index and mutation guard utilities.
- **Must be done before:** all implementation tickets.

### TT-0.2 — Link resolution unit tests
- **Source:** US-0.4, US-3.1, Epic 3
- **Description:** Implement tests for absolute, relative, magic, encoded, anchor,
  external and ambiguous links.

### TT-0.3 — Core compilation tests
- **Source:** US-1.1, US-1.2, US-1.3, US-6.1
- **Description:** Implement tests for ToC ordering, recursive embedding, circular
  dependencies, nested ToCs, and auto-headings.

### TT-0.4 — Asset deduplication tests
- **Source:** US-2.1, US-2.2, US-2.3
- **Description:** Implement tests for copying, rewriting, reuse, collision
  suffixes, and missing assets.

### TT-0.5 — TextMapper tests
- **Source:** US-4.1
- **Description:** Implement tests for block detection, rendering, caching,
  invalid dependency handling, placeholders and metadata.

### TT-0.6 — Control command and safety tests
- **Source:** US-5.1, US-8.1, US-8.2
- **Description:** Implement tests for removing control directives, SerializedQuery
  expansion, missing/unreadable inputs, and vault mutation checks.

### T-2.4 — Prevent false "Missing asset" warnings for generated asset paths
- **Issue:** Compiled output contains warnings such as
  `<!-- Warning: Missing asset: assets/Planning_1.png -->` even though the
  asset exists in `assets/`.
- **Root cause:** Running-text link conversion attempts to resolve generated
  asset destination paths as source vault files. Generated asset names are not
  source paths, so they are incorrectly reported as missing.
- **Proposed fix:** Detect asset-folder paths and generated asset basenames in
  `convertLinks`; leave valid asset references unchanged instead of emitting a
  missing-asset warning.
- **Tests:** Add cases covering asset-like running-text links.

### TT-0.9 — Asset path encoding tests
- **Source:** US-2.4
- **Description:** Test spaces and special characters in asset filenames,
  ensuring compiled references use `%20` and stable encodings.
- **Must be done before:** release.

### TT-0.8 — Output sanity checks
- **Source:** `tests/sanity-checks.md`, `docs/technical/tests.md` section 10
- **Description:** Implement size, asset-count, asset-reference, heading,
  internal-link, media no-loss, control-command, and vault mutation sanity
  checks.
- **Must be done with:** integration tests.

### TT-0.7 — Quality gates and performance tests
- **Source:** `docs/technical/tests.md` sections 1, 9
- **Description:** Configure typecheck, build, lint, coverage, integration and
  performance checks in CI.

## Implementation tickets

## T-0.1 — Obsidian plugin skeleton and settings
- **Source:** US-0.1, US-0.2, US-0.3, US-7.1
- **Description:** Create the Obsidian plugin scaffold, settings tab, command
  palette commands, progress notices, and read/write path validation.
- **Deliverables:** `manifest.json`, `package.json`, build config, `src/main.ts`,
  settings tab, compile command.
- **Tests:** US-7.1, vault mutation guard.

## T-0.2 — Vault context and file access
- **Source:** US-0.1, US-8.1
- **Description:** Bind the plugin to the active Obsidian vault and expose
  read-only file access helpers.
- **Deliverables:** vault service module.
- **Tests:** US-8.1, US-8.2.

## T-0.3 — Starting file and output selection
- **Source:** US-0.2, US-0.3
- **Description:** Implement settings/file picker flows for selecting the starting
  markdown file and output path, including defaults and overwrite confirmation.
- **Deliverables:** settings UI, path validation, confirmation modal.
- **Tests:** US-0.2, US-0.3, US-8.1.

## T-0.4 — Obsidian link resolution adapter
- **Source:** US-0.4, US-3.1
- **Description:** Resolve links through Obsidian metadata/cache first, with a
  deterministic fallback search and magic-link handling.
- **Deliverables:** resolver module and fallback search utilities.
- **Tests:** US-0.4, US-3.1, Epic 3 integration tests.

## T-1.1 — Recursive markdown compilation
- **Source:** US-1.1, US-1.2
- **Description:** Implement the compiler service that reads the starting file
  and embeds markdown includes inline in source order.
- **Deliverables:** compiler service, embedding processor, circular dependency
  detection.
- **Tests:** US-1.1, US-1.2, US-6.1, US-8.2.

## T-1.2 — Nested ToC expansion
- **Source:** US-1.3
- **Description:** Detect bullet/numbered lists of markdown links and expand them
  as embed lists recursively.
- **Deliverables:** ToC detector and recursive expansion logic.
- **Tests:** US-1.3, integration fixture assertions.

## T-2.1 — Asset copy and deduplication
- **Source:** US-2.1, US-2.2
- **Description:** Copy non-markdown files to `assets/`, rewrite references, and
  deduplicate by resolved absolute source path.
- **Deliverables:** asset manager, unique filename strategy, reuse logging.
- **Tests:** US-2.1, US-2.2, collision fuzz tests.

## T-2.2 — Anchor link conversion
- **Source:** US-2.3
- **Description:** Convert in-text markdown/wiki links to anchors using generated
  heading slugs.
- **Deliverables:** link converter, slugifier.
- **Tests:** US-2.3, US-6.1, edge-case fuzz tests.

## T-2.3 — Asset path normalization and encoding
- **Source:** US-2.4, US-2.5
- **Description:** Implement `normalizeAssetFilename` and `encodeAssetPath`; normalize
  copied asset names to lowercase with `_` separators and lowercase extensions,
  then encode references safely.
- **Deliverables:** utility and compiler changes.
- **Tests:** TT-0.9.

## T-3.1 — Absolute, relative, and magic link challenge cases
- **Source:** US-3.1
- **Description:** Validate all documented link formats, including URL-encoded
  paths and non-unique bare filenames.
- **Deliverables:** test fixtures and resolver hardening.
- **Tests:** US-3.1, integration fixture assertions.

## T-4.1 — TextMapper rendering core feature
- **Source:** US-4.1
- **Description:** Detect TextMapper blocks and render them through the installed
  `obsidian-text-mapper` plugin, cache results, and store PNGs under
  `assets/textmapper/`.
- **Deliverables:** renderer module, cache service, SVG-to-PNG strategy,
  placeholder fallback.
- **Tests:** US-4.1, US-8.2, performance gate.

## T-5.1 — Obsidian control command removal
- **Source:** US-5.1
- **Description:** Remove plugin control command fences and expand
  SerializedQuery sections.
- **Deliverables:** directive preprocessor, SerializedQuery handler.
- **Tests:** US-5.1, integration fixture assertions.

## T-6.1 — Auto-generated headings
- **Source:** US-6.1
- **Description:** Generate headings from filenames, replace leading heading
  lines, and preserve slug mappings.
- **Deliverables:** heading generator, heading map.
- **Tests:** US-6.1, US-2.3.

## T-6.2 — Reporting and statistics
- **Source:** US-6.2
- **Description:** Collect and present compile statistics and warnings.
- **Deliverables:** statistics tracker and summary notice/UI.
- **Tests:** US-6.2.

## T-7.1 — Plugin packaging and release
- **Source:** US-7.1, AGENTS.md
- **Description:** Configure TypeScript, esbuild, manifest, versions, linting,
  and release scripts.
- **Deliverables:** build configuration and release documentation.
- **Tests:** quality gates in `docs/technical/tests.md`.

## T-7.2 — Context-menu compilation
- **Source:** US-7.2
- **Description:** Register an Obsidian file-menu item for markdown files that
  starts compilation from the selected file.
- **Deliverables:** file-menu handler and settings update.
- **Tests:** manual smoke test.

## T-8.1 — Read-only safety and failsafes
- **Source:** US-8.1, US-8.2
- **Description:** Implement hash guards, preflight validation, graceful missing
  file handling, and no-write guarantees for source files.
- **Deliverables:** safety middleware and tests.
- **Tests:** US-8.1, US-8.2, vault mutation guard.

## T-9.1 — Test infrastructure and fixtures
- **Source:** `docs/technical/tests.md`
- **Description:** Create unit/integration fixtures, test harnesses, mutation
  guards, and CI commands.
- **Deliverables:** `tests/` structure, sample vault, automated tests.
- **Tests:** all stories.

## T-9.2 — Documentation and audits
- **Source:** all
- **Description:** Maintain documentation coherence, decision records, tickets,
  and audit notes under `development/`.
- **Deliverables:** ADRs, audit reports, test results.
- **Tests:** documentation review.
