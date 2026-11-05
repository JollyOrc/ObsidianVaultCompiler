# Draft tickets — Entry data from note properties (epic #108)

**Status:** Draft, 2026-11-05. **Not filed yet.**

These drafts are filed as GitHub issues (template "Ticket (maintainers)") only after:
1. the step-0 SCAR review
2. the stories in `docs/user-stories/userstories.md`, proposed as Epic 9, US-9.1 to US-9.4, plus an amendment to US-5.1
3. their tests

Each draft follows the ticket template. The fields that only the later steps can fill are marked *(at step 3)*. Examples are synthetic (no real vault data).

The **block format** is owned by its reader, Obsidian2Typst (its story "Entry data and statblock"). US-9.1 links that specification and does not restate it, so there is one contract with one owner. This follows SCAR-040 (an output format specified without naming the program that reads it).

## Open points for step 0 / step 1

- **Setting name and default:** `entryMarkerKeys`, default empty (feature off). Turning it on with `might, attacks, illustration, layout` is the vault's choice.
- **YAML output:** write the frontmatter values as they are (same YAML text) or re-serialise them? Proposed: re-serialise the selected keys with a fixed key order (the order of the setting) and two-space indent, so the output is deterministic.
- **In-band markers (SCAR-039):** the block is an in-band marker read by a later program. The class search must list every step that reads fenced blocks (US-1.4 code copy, US-5.1 removal, link rewriting, the TextMapper step) and decide for each that it leaves `o2t-entry` alone.

---

## T-9.1-A — Write entry data blocks from note properties

- **Source:** US-9.1 (to be written) AC-1 to AC-4; epic #108
- **Defect / Why:** US-5.2 removes all frontmatter, so per-note layout data never reaches the typesetter. Example: `Fen Hare.md` with `might: 3`, `attacks: ["Kick: 2d6"]`, `tags: [beast]` compiles today to `### Fen Hare`, then the body. The data is lost.
- **Change:** the frontmatter step (where US-5.2 removes the block) keeps the keys listed in `entryMarkerKeys`, removes the rest, and emits

  ````
  ### Fen Hare
  ```o2t-entry
  might: 3
  attacks:
    - "Kick: 2d6"
  ```
  ````

  directly under the note's heading, at whatever level that heading has. Add the setting to the settings tab, defaulting to empty.
- **Class search (SCAR-017):** every place that places a note's heading (embed, nested ToC expansion US-1.3, quote embed US-1.5, preamble files from US-5.2). Each one either gets the block or is decided "no block".
- **Guard search (SCAR-023):** the US-5.2 tests that assert "no frontmatter text in the output" must still hold when the setting is empty, and must allow the block when it is set.
- **Tests:**
  - setting empty → output byte-identical to today
  - one key set → block with that key only
  - a note at depth 3 inside a quote embed → block under its heading, not inside the quote prefix (or a decision against it)
  - a note without the keys → no block
  - two notes → two blocks, each under its own heading
- **Not measured here (SCAR-024):** what Obsidian2Typst does with the block.
- **Status:** Draft

## T-9.1-B — Fixed YAML form of the block

- **Source:** US-9.1 AC (determinism)
- **Defect / Why:** the same properties written with a different order or quoting in two notes must give the same block text. Otherwise the output isn't deterministic, and downstream diffs are noisy.
- **Change:** serialise the selected keys in the setting's order, with two-space indent and strings in double quotes when they contain `: ` or `#`. Lists are written in block style.
- **Class search (SCAR-017):** any other place that writes YAML (none known; to confirm).
- **Guard search (SCAR-023):** *(at step 3)*
- **Tests:**
  - `attacks: ['A: 1d6']` and `attacks:\n  - "A: 1d6"` give the same block
  - key order follows the setting, not the note
- **Not measured here (SCAR-024):** —
- **Status:** Draft

## T-9.2-A — Images named in properties are copied as assets

- **Source:** US-9.2 (to be written) AC-1 to AC-3
- **Defect / Why:** an image only in `illustration:` is never copied, because only body embeds are (US-2.1).
- **Change:** for keys named in a new setting `entryAssetKeys` (default `illustration`), resolve `[[images/hare.png]]`, `images/hare.png` and `![[hare.png]]` through the link resolution of US-0.4 / US-3.1. Copy the image with deduplication (US-2.2) and name normalisation (US-2.5), and write `assets/hare.png` into the block. An image that can't be found gives the missing-file warning, and the key is left out.
- **Class search (SCAR-017):** all asset paths (embeds, web images from US-2.6, TextMapper renders from US-4.7). The new caller must use the same dedupe map.
- **Guard search (SCAR-023):** the dedupe tests from US-2.2. The same image used as a body embed and as a property gives one asset.
- **Tests:**
  - three link forms → same asset path
  - a missing image → warning and no key
  - the same image in a body and a property → one file in `assets/`
- **Not measured here (SCAR-024):** how large the image prints.
- **Status:** Draft

## T-9.3-A — A note embedded twice becomes a link the second time

- **Source:** US-9.3 (to be written) AC-1, AC-2
- **Defect / Why:** a note listed in two lists is compiled twice, for example a creature tagged into two categories.
- **Change:** keep a set of embedded note paths per compilation. When a note is embedded again, emit `see [[#Heading]]` (in the anchor form of US-2.3) instead of the content. Add the setting `linkRepeatedEmbeds`, default on. The statistics gain `Duplicate embeds replaced by links: 1 (Note Name)`.
- **Class search (SCAR-017):** circular-dependency prevention (spec 6.3) already tracks a stack. Decide whether that stack and the new set interact (a cycle versus a repeat).
- **Guard search (SCAR-023):** tests that rely on a note appearing twice (for example the US-1.3 nested ToC tests). Each must be checked against the new default.
- **Tests:**
  - A embedded twice → second becomes a link, and the anchor resolves
  - setting off → two copies as today
  - repeat inside a nested embed
- **Not measured here (SCAR-024):** —
- **Status:** Draft

## T-9.4-A — Report notes that were expected but never compiled

- **Source:** US-9.4 (to be written) AC-1
- **Defect / Why:** a note whose tags put it in no generated list silently drops out of the book.
- **Change:** add the setting `expectCompiledFolders` (list of folders, default empty). After compiling, the statistics list `Not compiled: <note>` for every Markdown note in those folders, at any depth, that was never embedded.
- **Class search (SCAR-017):** the statistics report (spec 7.4) is the only output place.
- **Guard search (SCAR-023):** —
- **Tests:**
  - folder with 3 notes, 2 embedded → one line
  - setting empty → no line
  - subfolders count
- **Not measured here (SCAR-024):** —
- **Status:** Draft

## T-5.1-A — `dataviewjs` blocks are removed

- **Source:** US-5.1 (amendment) AC "Dataview … fenced code blocks are stripped"
- **Defect / Why:** US-5.1 names `dataview` blocks only. A `dataviewjs` block (used for a preview in the note) must not reach the output, and the entry data block (T-9.1-A) must stay directly under the heading even when such a block comes first in the body.
- **Change:** confirm the current behaviour with a test. If `dataviewjs` isn't removed, add it to the list of removed block languages.
- **Class search (SCAR-017):** all removed block languages (`dataview`, `meta-bind-embed`, `leaflet`, `calendarium`, `compressed-json`). Confirm the list is one table.
- **Guard search (SCAR-023):** *(at step 3)*
- **Tests:**
  - `dataviewjs` block → removed, with no extra blank lines left
  - with T-9.1-A on: heading, `o2t-entry` block, first paragraph, in that order
- **Not measured here (SCAR-024):** —
- **Status:** Draft

---

## Next steps (2026-11-05)

1. Step 0 is done: see `entry-data-scar-review.md` (30 gaps). The drafts' real-data examples were replaced, and so was the example in public #108.
2. Wait for the user's answers to the questions in that record (the block contract is shared with Obsidian2Typst #121 and decided together).
3. Measure first: the YAML form Obsidian's Properties panel writes, how property links resolve in the user's Obsidian, and how Obsidian2Typst's `yaml` 2.9.1 parses this compiler's output.
4. Step 1: write Epic 9 (US-9.1 to US-9.4) and the US-5.1 amendment in `userstories.md`, closing every gap in the review. US-9.1 waits for Obsidian2Typst's `entry-block.md`.
5. Uncommitted here: `.gitmodules` and the `scars` submodule (staged); renumbered references in `AGENTS.md`, `CLAUDE.md`, `docs/`, `tests/integration/code-blocks.test.ts`; `development/scripts/prepare-github-publish.sh` (`--exclude .git`); `development/drafts/`. Run the full gate and a publish dry run before committing. Commit only on the user's go.
