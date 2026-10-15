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

### TT-1.2 — Syntax-parity tests for heading-anchored embeds
- **Source:** US-1.2 (amended), global requirement "both embed syntaxes treated identically"
- **Description:** Every heading-anchored-embed behaviour must be tested for both
  `![[file.md#Heading]]` (wiki) and `![alt](file.md#Heading)` (markdown) syntax.
  Tests for the wiki syntax exist in `tests/integration/heading-embed.test.ts`.
  Tests for the markdown syntax are in `tests/integration/syntax-parity.test.ts`.
- **Scope:** section extraction, boundary detection, case-insensitive matching,
  auto-heading suppression, missing-anchor warning + WarningDetail attribution,
  mixed-syntax integration.
- **Status:** Implemented in v0.6.1.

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

---

## Missing test tickets (from coverage audit, 2026-10-15)

These tickets were created after cross-referencing all existing test files against
`docs/technical/tests.md`. Each ticket lists the exact test cases that must be
written; the TT-0.x tickets above described the intent but the tests were never
implemented.

### TT-1.1 — Link resolution unit tests
- **Source:** `docs/technical/tests.md` §3 Epic 0
- **File:** `tests/unit/link-resolution.test.ts` (create)
- **Depends on:** resolver functions to be implemented in T-0.4
- **Test cases to implement:**
  - `resolveAbsoluteLink` resolves a vault-root-relative path (`/folder/file.md`) to the correct `TFile`.
  - `resolveAbsoluteLink` returns `null` for a path that does not exist in the vault.
  - `resolveRelativeLink` resolves `../sibling/file.md` relative to the calling file's folder.
  - `resolveRelativeLink` normalizes `%20` encoding: `my%20file.md` and `my file.md` resolve to the same file.
  - `resolveMagicLink` returns the unique `TFile` when exactly one file matches the bare filename.
  - `resolveMagicLink` returns the lexicographically smallest path and records a warning when multiple files share the same basename.
  - `resolveMagicLink` returns `null` and records a warning when no file matches.
  - `resolveLinkWithObsidianCache` delegates to the Obsidian `MetadataCache` and returns its result without fallback when the cache resolves the link.
  - `resolveLinkWithObsidianCache` falls back to `resolveMagicLink` when the cache returns `null`.

### TT-1.2 — Core compilation unit tests
- **Source:** `docs/technical/tests.md` §3 Epic 1
- **File:** `tests/integration/compile-basic.test.ts` (extend) and/or `tests/unit/compiler.test.ts` (create)
- **Depends on:** TT-1.1, T-1.1
- **Test cases to implement:**
  - `![alt](file.md)` image-embed syntax embeds the file content just as `![[file.md]]` wiki syntax does (one test per syntax, same assertion).
  - A circular include (`A.md` → `B.md` → `A.md`) emits exactly one `<!-- Circular dependency avoided: B.md -->` comment at the point of the second visit and does not recurse infinitely.
  - A file that appears in two separate ToC entries is embedded in full **at each occurrence**; each ToC reference produces a complete embed of the file's content at that position in the document. (Deduplication via `processedStack` applies only to circular-reference prevention, not to non-circular repeated entries.) See TT-2.1 for the canonical repeated-embed test cases.
  - A bullet list of markdown links in a file is detected as a nested ToC and each entry is recursively expanded in order.
  - Nested ToC expansion descends at least two levels deep: a ToC entry that itself contains a ToC is also expanded.

### TT-1.3 — Asset deduplication unit tests
- **Source:** `docs/technical/tests.md` §3 Epic 2
- **File:** `tests/unit/asset-manager.test.ts` (create) and `tests/integration/compile-basic.test.ts` (extend)
- **Depends on:** T-2.1
- **Test cases to implement:**
  - A PDF file referenced in a markdown source is copied to `assets/` and its reference rewritten.
  - An audio file (`.mp3`) referenced in markdown is copied and its reference rewritten.
  - A video file (`.mp4`) referenced in markdown is copied and its reference rewritten.
  - A generic binary file (e.g. `.zip`) referenced in markdown is copied and its reference rewritten.
  - A second reference to the same resolved source path reuses the first destination path — no second copy is made and no second `assets/` entry is created.
  - Two distinct source files with the same basename (`folder-a/map.png` and `folder-b/map.png`) are copied as `assets/map.png` and `assets/map_1.png` respectively.
  - Copying the same source path twice produces exactly one file in `assets/` (idempotent).
  - When asset reuse occurs, a log or warning entry records which source was reused and which destination it maps to.

### TT-1.4 — Link challenge unit tests
- **Source:** `docs/technical/tests.md` §3 Epic 3
- **File:** `tests/integration/output-links.test.ts` (extend)
- **Depends on:** TT-1.1, T-2.2
- **Test cases to implement:**
  - A relative markdown link (`[text](../other/file.md)`) is converted to an anchor (`[text](#slug-for-file)`) in the compiled output.
  - A bare wiki-style magic link (`[[filename]]` without path) is converted to an anchor referencing the unique matching file's slug.
  - When a bare filename matches multiple vault files, the link resolves to the lexicographically smallest path, is converted to an anchor, and a warning entry is recorded in `result.warnings`.

### TT-1.5 — Control command unit tests
- **Source:** `docs/technical/tests.md` §3 Epic 5
- **File:** `tests/unit/control-commands.test.ts` (create) and/or `tests/integration/control-commands.test.ts` (create)
- **Depends on:** T-5.1
- **Test cases to implement:**
  - A fenced block with language tag `meta-bind-embed` is absent from compiled output (no fence, no content).
  - A fenced block with language tag `leaflet` is absent from compiled output.
  - A fenced block with language tag `calendarium` is absent from compiled output.
  - A fenced block with language tag `compressed-json` is absent from compiled output.
  - A `SerializedQuery` section is replaced by the content it references rather than left as-is.
  - After compilation, no known control-fence language tag (`meta-bind-embed`, `leaflet`, `calendarium`, `compressed-json`, `query`, `SerializedQuery`) appears in the output.

### TT-1.6 — Output quality unit tests
- **Source:** `docs/technical/tests.md` §3 Epic 6
- **File:** `tests/integration/compile-basic.test.ts` (extend) and `tests/unit/heading-gen.test.ts` (create)
- **Depends on:** T-6.1, T-6.2
- **Test cases to implement:**
  - A source file whose first line is a markdown heading (`# Existing Heading`) has that line replaced by the autogenerated filename-derived heading in the compiled output; the original heading text does not appear.
  - A reference to a missing file produces the exact comment `<!-- Warning: Missing include: filename.md -->` at the include site (not just any warning string).
  - A reference to an unreadable file produces the exact comment `<!-- Warning: Unreadable file: filename.md -->` at the include site.
  - `result.stats` after a compilation contains all required fields with correct values: total file count, asset count, `mapsRendered`, `mapsDeduplicated`, warning count, and missing-reference count.

### TT-1.7 — Data safety unit tests
- **Source:** `docs/technical/tests.md` §3 Epic 8
- **File:** `tests/integration/vault-safety.test.ts` (create)
- **Depends on:** T-8.1
- **Test cases to implement:**
  - Source vault file SHA-256 hashes are unchanged after a full compilation that processes markdown files, assets and TextMapper blocks (not just the TextMapper-specific case already covered).
  - No file is created inside the source vault directory tree except under the configured output and assets paths.
  - A compilation that fails preflight (e.g. output path is inside the source directory and no override is set) does not write any output file; the output path does not exist after the failed run.
  - A TextMapper renderer that takes longer than the configured timeout is cancelled; the block is replaced with a placeholder warning comment and the compilation continues with the remaining content.

### TT-1.8 — Property-based and fuzz tests
- **Source:** `docs/technical/tests.md` §4
- **File:** `tests/fuzz/` (create directory and four files)
- **Note:** Use `node:test` + randomised inputs or a property-testing micro-library. No external fuzz framework required; 1,000 random samples per run is sufficient.
- **Test cases to implement:**
  - Fuzz `slugify` with 1,000 random strings containing Unicode, spaces, underscores, punctuation and numeric prefixes: assert the result is non-empty, contains no path separator characters, and is stable (same input → same output).
  - Fuzz `resolveMagicLink` / `resolveLinkWithObsidianCache` with random combinations of absolute, relative, `%20`-encoded, and bare filenames against a randomised vault of 10–50 files: assert the resolver never throws and always returns either a valid `TFile` or `null`.
  - Fuzz asset collision handling: generate 50–200 random filenames where many share the same basename and assert that every output path is unique, no file is silently overwritten, and all collision-suffix filenames follow the `name_N.ext` convention.
  - Fuzz TextMapper block parsing (`altForTextMapper`, `extractIncludes`, `buildPlaceholder`) with empty blocks, comment-only blocks, blocks with 0–10 random terrain labels and random `include` lines: assert no exception is thrown and the return type matches the declared signature.

### TT-1.9 — Fixture vault integration assertions
- **Source:** `docs/technical/tests.md` §5 assertions 5, 7, 8
- **File:** `tests/integration/fixture-vault.test.ts` (create); extend fixture vault with circular-include and control-command fixtures
- **Depends on:** TT-1.1, TT-1.2, TT-1.5, fixture files described below
- **Fixture additions required:**
  - Add a circular reference: have `A.md` embed `B.md` via `![[B.md]]` and `B.md` embed `A.md` via `![[A.md]]`.
  - Add an unreadable file reference: add a `![[missing.md]]` line to `index2compile.md`.
  - Add a control-command fence: add a `leaflet` fenced block to `A.md`.
- **Test cases to implement:**
  - Compiled output contains warning comments for the circular include, the missing file and the unreadable reference (assertion 5).
  - No `leaflet`, `meta-bind-embed`, `calendarium`, `compressed-json` or `SerializedQuery` fence tag appears anywhere in the compiled output (assertion 7).
  - Every embedded file whose first content line is a heading has that heading replaced by the filename-derived heading in the output; the original heading text does not appear as a top-level heading (assertion 8).

---

## Missing test tickets (from coverage audit, 2026-10-15 — round 2)

These seven tickets address the remaining gaps found after TT-1.1 through TT-1.9 were implemented.

### TT-2.1 — Repeated non-circular files are re-embedded per ToC order

- **Source:** `docs/technical/tests.md` §3 Epic 1 — "Repeated files are embedded only when required by source/ToC order."
- **File:** `tests/integration/compile-basic.test.ts` (extend)
- **Depends on:** T-1.1 (core compiler implementation)
- **Context:** The compiler uses `processedStack` (a call-stack, not a visited set) for circular detection.  A file that appears in the ToC twice via *different, non-circular paths* must be fully embedded on each occurrence; this is distinct from the circular case where the second visit is skipped.  No test currently asserts this behaviour.
- **Test cases to implement:**
  - A ToC that lists `A.md` twice (e.g. `![[A.md]]` on lines 1 and 3 of the index, with unrelated content between them) embeds `A.md`'s full content at both positions in the output.
  - After a circular include is resolved (`A → B → A` is broken at the second `A`), returning to the index and re-embedding `A` via a fresh ToC entry does embed `A` again (the stack has unwound, so `A` is no longer in `processedStack`).
  - A three-level chain (`index → A → B`) where `B` also appears as a direct ToC entry in `index` embeds `B`'s content twice: once inside `A` and once directly, in document order.

---

### TT-2.2 — External HTTP(S) links survive compilation unchanged

- **Source:** `docs/technical/tests.md` §3 Epic 3 — "External HTTP(S) links remain unchanged."
- **File:** `tests/integration/output-links.test.ts` (extend)
- **Depends on:** T-2.2 (link rewriting pass)
- **Context:** The existing "only contains portable link targets" test accepts `https://` URLs in the link-portability scan but never asserts that a specific external URL passes through verbatim.  A regression in the link rewriter could mangle or drop external links without any current test catching it.
- **Test cases to implement:**
  - A markdown link `[text](https://example.com/path?q=1)` in a compiled file appears in the output with exactly the same href — `https://example.com/path?q=1` — not rewritten to an anchor or stripped.
  - A markdown link `[text](http://insecure.example.com)` (plain HTTP) appears in the output with exactly the same href.
  - A `mailto:` link `[contact](mailto:user@example.com)` appears in the output unchanged.
  - An external link to a URL that happens to share a filename component with a vault file (e.g. `https://cdn.example.com/A.md`) is not rewritten to an anchor; it passes through as-is.

---

### TT-2.3 — `computePngDimensions` preserves aspect ratio within 1 px rounding

- **Source:** `docs/technical/tests.md` §3 Epic 4 — "`computePngDimensions` preserves aspect ratio within 1 px rounding."
- **File:** `tests/unit/textmapper.test.ts` (extend, add inside the existing `computePngDimensions` describe block)
- **Depends on:** T-4.3 (PNG dimension computation implementation)
- **Context:** The existing `computePngDimensions` tests cover landscape/portrait/square scaling to 2048 and the "no upscale" case, but none of them verify that the *aspect ratio* is maintained after integer rounding.  A broken implementation could scale width to 2048 but round height in a way that distorts the image.
- **Test cases to implement:**
  - Given a landscape SVG of 3000 × 1800 (ratio 5:3), `computePngDimensions` returns width 2048 and height in the range [1227, 1229] (2048 × 1800 / 3000 = 1228.8).
  - Given a portrait SVG of 600 × 1000 (ratio 3:5), `computePngDimensions` returns height 2048 and width in the range [1227, 1229] (2048 × 600 / 1000 = 1228.8).
  - Given an irregular SVG of 1920 × 1080, `computePngDimensions` returns width 2048 and height 1152 (2048 × 1080 / 1920 = 1152.0 exactly — no rounding needed).
  - The ratio `width / height` of the output differs from the ratio `width / height` of the input by less than `1 / max(outputWidth, outputHeight)` (i.e. at most one pixel of distortion on the long edge).

---

### TT-2.4 — Fixture vault: compiled output contains all files in index order

- **Source:** `docs/technical/tests.md` §5 assertion 1 — "The compiled output contains all included files in order."
- **File:** `tests/integration/fixture-vault.test.ts` (extend, add inside the existing describe block)
- **Depends on:** TT-1.9 (fixture vault test infrastructure already set up)
- **Context:** The fixture vault integration test currently checks warnings, fence removal, and heading replacement but does not assert that the index's ToC entries appear in document order.  A bug that re-ordered or dropped a non-circular, non-missing entry would go undetected.
- **Test cases to implement:**
  - The compiled output from `index2compile.md` contains a section derived from `A.md` before a section derived from `B.md` (i.e. the first occurrence of "Hello from B." follows the first content unique to A, reflecting ToC order).
  - The position of `region-map.md`'s content in the output comes after the content of both `A.md` and `B.md`, matching its position as the third entry in the index.
  - `result.stats.filesProcessed` equals the number of successfully embedded files (A, B, region-map, and the index itself, minus the missing `missing.md`) — confirming no silent drop.

---

### TT-2.5 — Fixture vault: assets are copied once and referenced correctly

- **Source:** `docs/technical/tests.md` §5 assertion 3 — "Assets are copied once and referenced correctly."
- **File:** `tests/integration/fixture-vault.test.ts` (extend)
- **Depends on:** TT-1.9
- **Context:** `media.png` is referenced in the fixture vault and is a deduplicated asset case (same file referenced from multiple places).  No fixture-vault assertion currently checks the `stats.assetsCopied` count or that the output contains an `assets/` reference for `media.png`.
- **Test cases to implement:**
  - `result.stats.assetsCopied` is at least 1 after compiling the fixture vault (one unique asset source was processed).
  - The compiled output contains at least one `assets/media.png` reference (or `assets/media_N.png` if a collision suffix was applied), confirming the asset path rewrite is in effect.
  - `result.stats.assetsDeduplicated` is 0 or greater and does not exceed the number of times `media.png` is referenced minus 1 (i.e. deduplication count is consistent with reference count).

---

### TT-2.6 — Fixture vault: in-vault links become anchor links

- **Source:** `docs/technical/tests.md` §5 assertion 4 — "Anchor links point to generated slugs."
- **File:** `tests/integration/fixture-vault.test.ts` (extend)
- **Depends on:** TT-1.9
- **Context:** `A.md` contains `- [[B]]`, a bare wiki link that should become an anchor pointing to B's slug.  No fixture-vault test currently verifies that internal links are converted to anchors.
- **Test cases to implement:**
  - The compiled output does not contain any `[[...]]` wiki link syntax (all wiki links have been rewritten).
  - The compiled output contains an anchor link matching `[B](#b)` or `[B](#b-<slug>)` (the exact slug depends on the heading generator), confirming the `[[B]]` link in `A.md` was rewritten.
  - The compiled output contains no markdown link whose `href` is a `.md` filename (e.g. `[text](A.md)` must not appear); all internal `.md` hrefs have been converted to `#slug` anchors.

---

### TT-2.7 — Fixture vault: TextMapper block produces a PNG ref or placeholder

- **Source:** `docs/technical/tests.md` §5 assertion 6 — "TextMapper output contains either a PNG reference or placeholder warning."
- **File:** `tests/integration/fixture-vault.test.ts` (extend)
- **Depends on:** TT-1.9; the `region-map.md` fixture file already contains a `text-mapper` block
- **Context:** `region-map.md` has a `text-mapper` fenced block.  The fixture-vault test must confirm this block was processed — either rendered to a PNG (if a renderer is available) or replaced by a placeholder warning comment.  Currently no assertion touches the TextMapper outcome at all, so a regression that left the raw fence in place would go undetected.
- **Test cases to implement:**
  - The compiled output does not contain a raw ` ```text-mapper ``` ` fence from `region-map.md` (the block has been processed regardless of renderer availability).
  - The compiled output contains *either* a markdown image reference `![...](assets/textmapper/...)` *or* a warning comment matching `<!--.*Warning.*TextMapper.*-->` (placeholder path), but not both and not neither.
  - If the test environment has no `TextMapperRenderer` configured (i.e. the compiler is constructed without a `renderer` option), the output contains the placeholder warning comment and `stats.mapsRendered` equals 0.

---

### T-8.4 — Track link/embed provenance through the full compilation pipeline

- **Source:** US-8.4 (amended — source location must always refer to the original vault file)
- **Files:** `plugin/src/compiler.ts`
- **Depends on:** T-2.1, T-5.1

- **Problem:** `convertLinks` and `verifyOutputLinks` run on the already-assembled compiled output. When they detect a broken or unresolvable link they emit a `WarningDetail` with `file: 'compiled-output'` and a line number within the merged document. That is not useful to the user — they need to know which vault file the bad link came from, not where it landed in the output.

- **Root cause:** By the time `convertLinks` runs, the content from all source files has been concatenated. There is no in-band marker left that links a character position in the merged string back to the source file that contributed it.

- **Required change:** Introduce a provenance-tracking mechanism so that every link or embed processed in post-assembly passes can be attributed to its original vault source file and line.

  Possible approaches (choose one):
  1. **Inline sentinel comments** — after assembling each file's content block, prefix it with a hidden HTML comment `<!-- source: path/to/file.md -->`. Post-processing passes can scan backwards from the warning position to find the nearest sentinel and extract the vault path and recompute the line offset within that block.
  2. **Offset map** — after assembly, build a sorted array of `{ startOffset, endOffset, vaultPath }` entries. Post-processing passes look up the character offset of any warning in this map to retrieve the originating vault path and line.
  3. **Pre-pass before assembly** — move all link validation into the per-file `processMarkdown` stage (before assembly), where the current vault path is already known. This eliminates the need for provenance tracking at the cost of detecting only links that are invalid at parse time, not links that become invalid because a referenced heading doesn't exist in the final assembled output.

- **Acceptance criteria:**
  - No `WarningDetail` entry in any `CompileResult` has `file === 'compiled-output'`.
  - Every `WarningDetail` entry has a `file` that is a valid vault-relative path of a file that exists in the vault, and a `line` that is the 1-based line number within that source file where the offending link appears.
  - The existing warning-detail tests continue to pass.
  - A new unit test: a vault containing `A.md` (with a broken `[[missing]]` link) and `index.md` (embedding `A.md`) produces a `WarningDetail` with `file === 'A.md'` and `line === <correct line>`, not `file === 'compiled-output'`.

---

## TT-7.1-A — Prefix parser (`parsePrefixDepth`)

- **Source:** US-7.1
- **Branch:** feature/heading-normalisation
- **Description:** Implement a pure function `parsePrefixDepth(filename: string): number | null` that extracts the numeric prefix from a filename and returns the number of segments (depth), or `null` if no valid prefix is present.
  - Strip leading zeros from each segment before counting: `01.03.02 Title.md` → depth 3.
  - Only an all-numeric dot-separated prefix at the start of the basename qualifies.
  - Return `null` for filenames with no such prefix.
- **Acceptance criteria:**
  - `parsePrefixDepth('1 Title.md')` → 1
  - `parsePrefixDepth('1.3 Title.md')` → 2
  - `parsePrefixDepth('1.3.2 Title.md')` → 3
  - `parsePrefixDepth('01.03.02 Title.md')` → 3
  - `parsePrefixDepth('Overview.md')` → null
  - `parsePrefixDepth('Magic.md')` → null

---

## TT-7.1-B — Heading offset algorithm (`normaliseHeadings`)

- **Source:** US-7.1
- **Branch:** feature/heading-normalisation
- **Description:** Implement `normaliseHeadings(content: string, targetDepth: number, parentDepth: number): { content: string; clamped: boolean }` that:
  1. Finds the first heading in `content` and removes it (option b — replaced by the caller with a filename-derived heading at `targetDepth`).
  2. Computes `offset = targetDepth − firstHeadingLevel` and applies it to all remaining headings.
  3. Clamps any resulting heading level to [1, 6]; sets `clamped = true` if any clamping occurred.
  4. Inversion clamping: if `targetDepth < parentDepth + 1`, use `parentDepth + 1` instead and set `clamped = true`.
  5. If `content` contains no headings, returns it unchanged with `clamped = false`.
- **Acceptance criteria:** covered by TT-7.1-A/B unit tests and the integration test suite.

---

## TT-7.1-C — Compiler integration (toggle + option)

- **Source:** US-7.1
- **Branch:** feature/heading-normalisation
- **Description:** Wire the normalisation into `InMemoryVaultCompiler`:
  - Add `normaliseHeadings?: boolean` to `CompilerOptions`. Default `false`.
  - Add `parentDepth: number` parameter to `processMarkdown()` (internal); root call passes 0.
  - When `normaliseHeadings` is on, after processing a file's raw content and before returning from `processMarkdown()`:
    1. Determine `targetDepth` from `parsePrefixDepth(basename)` or `parentDepth + 1` if null.
    2. Apply inversion floor: `effectiveDepth = max(targetDepth, parentDepth + 1)`.
    3. Call `normaliseHeadings(content, effectiveDepth, parentDepth)`.
    4. Prepend the filename-derived heading at `effectiveDepth`.
    5. If `clamped`, push a `WarningDetail`.
  - Pass `effectiveDepth` as the `parentDepth` for any recursive embeds within the file.
- **Acceptance criteria:** all 25 heading-normalisation integration tests pass; all 289 prior tests remain green.

---

## TT-7.1-D — Section embed normalisation

- **Source:** US-7.1
- **Branch:** feature/heading-normalisation
- **Description:** When `normaliseHeadings` is on and a heading-anchored embed (`![[file.md#Heading]]`) is processed, the extracted section's headings must be shifted so the shallowest maps to `embeddingFileDepth + 1`. The target file's own prefix is not consulted for section embeds.
- **Acceptance criteria:** the two section-embed normalisation integration tests pass.

---

## TT-7.1-E — Settings UI toggle

- **Source:** US-7.1
- **Branch:** feature/heading-normalisation
- **Description:** Add a "Normalise headings" toggle to the Obsidian plugin settings panel (`plugin/src/main.ts`). The setting is stored in `VaultCompilerSettings` as `normaliseHeadings: boolean` (default `false`) and passed to `InMemoryVaultCompiler` as `options.normaliseHeadings`.
- **Acceptance criteria:** toggle appears in plugin settings; toggling it persists across Obsidian restarts; compiling with it on/off produces the expected output.
