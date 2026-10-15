# Vault Compiler — User Stories and Specifications

## Context

The compiler is delivered as an **Obsidian community plugin** that runs against the
vault currently open in Obsidian.

Its input is a starting markdown file. By default this is
`index2compile.md` at the vault root, whose contents form a Table of Contents
(ToC). The compiler produces one portable compiled markdown document plus an
`assets/` directory containing all referenced non-markdown files exactly once.

The plugin operates read-only with respect to the source vault: it reads vault
files and writes only the configured compiled master file and its `assets/`
folder.

## Resolved decisions

- The active Obsidian vault is implicit; no separate vault path is configured.
- Link resolution prefers Obsidian's metadata and file index before using plugin
  fallback search.
- The `assets/` directory is created next to the compiled output file.
- A bare "magic" filename is assumed to be unique across the vault; if it is
  not, the lexicographically smallest matching path is used and a warning is
  logged.
- TextMapper render failures replace the original code block with a placeholder
  line plus a warning comment.
- TextMapper diagram rendering assumes the `obsidian-text-mapper` community
  plugin is installed and enabled in the same vault; its bundled parser and
  resource files may be reused.
- TextMapper rendering is a core feature, but it can be disabled in plugin
  settings; when disabled or unavailable, original TextMapper blocks are
  preserved with a warning comment.
- Overwriting an existing configured output file or assets requires explicit
  user confirmation.
- Only Obsidian plugin control code fences (`meta-bind-embed`, `leaflet`,
  `calendarium`, `compressed-json`, and similar) are removed.
- Any bullet or numbered list whose items are markdown links is treated as a
  Table of Contents to expand.
- Original vault files are never modified by the compilation process.
- A heading-anchored embed (`![[File#Heading]]`) embeds only the named section
  and everything beneath it until the next heading of equal or higher level; it
  does not embed the whole file.
- **Both embed syntaxes are treated identically throughout the compiler.** Every
  embedding behaviour — recursive inclusion, heading-anchored section extraction,
  auto-heading injection, circular-dependency detection, and missing-reference
  warnings — applies equally to `![[file.md]]` (wiki syntax) and
  `![alt](file.md)` (standard markdown syntax). No behaviour may be implemented
  for one syntax without being implemented for the other.

## Epic 0 — Vault context and link resolution

### US-0.1 Use the current Obsidian vault
**As an** Obsidian user  
**I want** the compiler to operate on the vault that is currently open  
**So that** no separate vault path needs to be configured.

**Acceptance criteria**
- The plugin operates exclusively on the active Obsidian vault.
- All file searches stay within the active vault boundaries.
- No vault-root configuration is required.

### US-0.2 Select the starting file
**As an** Obsidian user  
**I want** to choose any markdown file in the current vault as the compilation
entry point  
**So that** the tool is not hard-coded to one document.

**Acceptance criteria**
- A plugin setting or command-palette action selects the starting markdown file.
- The default starting file is `index2compile.md` at the vault root when present.
- The starting file is selected through Obsidian's native quick-switcher
  file-picker modal (identical to Obsidian's own "Open file" command);
  the user types or picks a vault note, and the path is saved to plugin settings.
- If the selected file does not exist, the plugin shows an in-app error notice
  and does not compile.

### US-0.3 Select output location and name
**As an** Obsidian user  
**I want** to choose the output folder and output filename separately  
**So that** outputs from different runs do not overwrite each other.

**Acceptance criteria**
- Plugin settings provide separate output folder and filename fields.
- A system or Obsidian folder picker can choose the output folder.
- The `assets/` directory is created next to the chosen output file.
- The plugin uses Obsidian vault and file APIs for all read/write operations.
- Before overwriting an existing configured output file or assets, the plugin
  asks for explicit confirmation.

### US-0.4 Use Obsidian's link database for resolution
**As an** Obsidian user  
**I want** link resolution to use Obsidian's metadata and file index  
**So that** absolute, relative, alias, anchor and bare "magic" links resolve the
same way they do in Obsidian.

**Acceptance criteria**
- The plugin queries Obsidian's link cache/metadata before falling back to its
  own search.
- Absolute and relative markdown links are resolved through Obsidian's path
  resolution rules first.
- Bare filenames are resolved as Obsidian resolves them; only if Obsidian cannot
  resolve does the plugin perform a deterministic fallback search with a
  warning.
- Link targets that Obsidian reports as unresolved are reported as missing in
  the compiled output.

## Epic 1 — Core compilation

### US-1.1 Single master file from ToC
**As a** vault owner  
**I want** the compiler to read the starting file and copy the contents of each
linked file into one master markdown file, in ToC order  
**So that** the whole vault export can be read as one document.

**Acceptance criteria**
- The input defaults to `index2compile.md` but can be overridden.
- Markdown includes are inserted inline, in source order.
- The original Table of Contents list itself is removed from the compiled
  output; only the embedded contents of its listed files remain.
- The master file is written to the configured output path.
- Original vault files are never modified.

### US-1.2 Recursive embedding
**As a** vault owner  
**I want** any markdown file embedded inside another included file to be copied
into the master file at the correct location  
**So that** nested content is preserved automatically.

**Acceptance criteria**
- `![[file.md]]` and `![alt](file.md)` both trigger recursive embedding.
- A heading-anchored embed — `![[file.md#Heading]]` (wiki syntax) or
  `![alt](file.md#Heading)` (markdown syntax) — embeds **only the named
  section**: the heading line itself and all content beneath it up to (but not
  including) the next heading of equal or higher level. The rest of the file is
  not included. This mirrors Obsidian's native section-embed behaviour, and
  applies equally regardless of which embed syntax is used.
  - Heading anchors are matched after URL-decoding. Obsidian writes
    percent-encoded anchors (e.g. `#Body%20Magic` for a heading named
    `Body Magic`); the compiler decodes these before comparing against heading
    text, so encoded and unencoded anchors resolve to the same section.
  - If the named heading exists, the auto-heading injection (US-6.1) for that
    file is **suppressed**, because the embed already begins with the target
    heading rather than the file's top-level heading.
  - If the named heading does not exist in the target file, the embed is treated
    as a missing reference: a warning comment
    `<!-- Warning: Missing heading anchor: File#Heading -->` is emitted and a
    `WarningDetail` is recorded.
- Circular references are detected and recorded as HTML comments:
  `<!-- Circular dependency avoided: file.md -->`.
- A file is embedded again only when required by the source/ToC order.

### US-1.3 Nested ToC expansion
**As a** vault owner  
**I want** a list of markdown links inside a file to be treated as a new Table
of Contents and imported in order  
**So that** section-level indexes are expanded automatically.

**Acceptance criteria**
- A bullet or numbered list is interpreted as an embed list **only when every item
  in the list is a markdown link** (wiki `[[…]]` or standard `[text](…)` syntax).
  A list that contains even one plain-text item is left as-is and is not expanded.
- Items are processed in listed order.
- Nested ToCs expand recursively.

## Epic 2 — Asset handling and deduplication
### US-2.1 Copy embedded media to `assets/`
**As a** vault owner  
**I want** every embedded non-markdown file to be copied into an `/assets`
folder next to the compiled output  
**So that** the compiled document remains portable.

**Acceptance criteria**
- Images, PDFs, audio, video and other supported binary files are copied.
- Each copied file is referenced with a relative path such as
  `assets/filename.png`.
- Media references in the master file are rewritten to point to `assets/`.

### US-2.2 Deduplicate identical assets
**As a** vault owner  
**I want** the same physical file referenced many times to be copied only once  
**So that** the assets folder does not grow with duplicates.

**Acceptance criteria**
- Deduplication is by resolved absolute source path.
- The first reference creates the copy; later references reuse the destination
  path.
- Different files that share a basename receive `_1`, `_2`, ... suffixes.
- A log entry records when an existing copy is reused.

### US-2.3 Link conversion to anchors
**As a** reader of the compiled document  
**I want** in-text links to other markdown files to become anchor links in the
master file  
**So that** navigation still works inside the single file.

**Acceptance criteria**
- `[[file]]` and `[text](file.md)` become `[label](#slug)` where possible.
- Slugification preserves numeric prefixes
  (`1.3.1 Combat` -> `1.3.1-combat`).
- Missing link targets are reported as HTML comments.

### US-2.4 Handle spaces and special characters in asset paths
**As a** vault owner  
**I want** asset references with spaces or non-standard characters to be
written safely in the compiled markdown  
**So that** links remain valid in the exported document.

**Acceptance criteria**
- Asset filenames containing spaces or non-standard characters are handled by
  the normalization defined in US-2.5 (spaces → `_`, lowercased) before the file
  is copied to disk.
- The compiled markdown reference uses the normalized filename produced by US-2.5;
  `%20` percent-encoding is **not** used in compiled references when normalization
  is applied.
- Any character that cannot be represented as a valid cross-platform filename
  character is replaced with `_`.

### US-2.5 Normalize copied asset filenames
**As a** vault owner  
**I want** copied asset filenames to be normalized and predictable  
**So that** links and filesystem assets remain consistent across platforms.

**Acceptance criteria**
- Copied asset basenames are lowercased.
- Spaces and other non-standard characters are replaced with `_`.
- File extensions are lowercased.
- Compiled markdown links use the normalized filename.
- Original source filenames are preserved by deduplication tracking.

## Epic 3 — Link resolution challenge

### US-3.1 Resolve absolute, relative and magic links
**As a** vault owner  
**I want** the compiler to handle absolute paths, relative paths and bare
filenames  
**So that** every vault link style resolves correctly.

**Acceptance criteria**
- Absolute links are resolved from the vault root.
- Relative links (`../../folder/file.md`, spaces encoded as `%20`) are
  normalized.
- A "magic" bare filename resolves to the unique file with that name anywhere
  in the vault tree.
- When more than one file shares a name, the lexicographically smallest full
  path wins, with a warning logged.
- Heading anchors (`File#Heading` and `#Heading`) are resolved within the
  target file by matching the heading text case-insensitively after stripping
  leading `#` characters and collapsing whitespace. A heading anchor that does
  not match any heading in the target file is reported as a missing reference.

## Epic 4 — TextMapper diagrams

### US-4.1 Render text-mapper blocks as images
**As a** vault owner  
**I want** text-mapper code blocks to be rendered to PNG and embedded as images  
**So that** hex-map diagrams survive the compilation process intact.

**Acceptance criteria**
- Blocks fenced as ` ```text-mapper ` are detected throughout the compiled
  document tree.
- Each unique block (identified by content hash) is rendered once; identical
  blocks in different files reuse the same output image.
- Rendered images are stored under `assets/textmapper/` using the content hash
  as the filename.
- The fenced block is replaced by a standard markdown image reference pointing
  to the rendered file.
- If rendering is disabled in plugin settings, or if the block cannot be
  rendered for any reason, the original fenced block is preserved in the output
  together with a warning comment.

### US-4.2 Use the installed text-mapper plugin as the rendering engine
**As a** vault owner  
**I want** the compiler to use the `text-mapper` community plugin that is
already installed in my vault as its rendering engine  
**So that** compiled maps look identical to what I see while editing in
Obsidian.

**Acceptance criteria**
- The compiler detects whether the `text-mapper` plugin is installed and
  enabled in the current vault by querying `app.plugins.plugins['text-mapper']`
  at compile time.
- When the plugin is available, the compiler delegates all parsing and SVG
  generation to its `TextMapperParser` class rather than to any separate npm
  package or subprocess.
- The `TextMapper` class exported by the installed plugin is used directly;
  the compiler does not duplicate the parser logic.
- If the `text-mapper` plugin is not installed or is disabled, the compiler
  falls back to its own bundled copy of the parser (see US-4.3) and logs a
  notice to the user.
- The compiler never modifies, patches, or monkey-patches the installed plugin.

### US-4.3 Bundle a fallback copy of the TextMapper parser
**As a** vault owner  
**I want** the compiler to still render text-mapper blocks even when the
`text-mapper` community plugin is not installed  
**So that** I can use the compiler without being forced to install a second
plugin.

**Acceptance criteria**
- The compiler bundles the `TextMapperParser` source (from the open-source
  obsidian-text-mapper repository) as a local module within the plugin source
  tree.
- The bundled parser is used only when the installed `text-mapper` plugin is
  absent or disabled.
- The bundled parser version is noted in `docs/technical/dependencies.md` with
  the upstream commit or release it was taken from.
- Rendering results from the bundled parser are functionally equivalent to
  results from the installed plugin for the same input.

### US-4.4 Render SVG in-memory without Node.js filesystem access
**As a** developer  
**I want** the TextMapper rendering pipeline to operate entirely in memory
using DOM APIs  
**So that** the compiler works on mobile Obsidian and does not leave temporary
files on disk.

**Acceptance criteria**
- The rendering path does not call Node.js `require('fs')`, `require('os')`, or
  `require('path')`.
- No temporary files are written to the operating system's temp directory
  during rendering.
- SVG is generated by calling `parser.svg(element)` on an off-screen
  `HTMLElement` and extracting the resulting `innerHTML`; the element is
  never attached to the visible document.
- The implementation compiles and passes type-checking when `isDesktopOnly` is
  `false` in `manifest.json`.

### US-4.5 Convert rendered SVG to PNG with correct dimensions
**As a** vault owner  
**I want** rendered text-mapper PNGs to have the correct aspect ratio and
resolution  
**So that** maps are not distorted or cropped when embedded in the compiled
document.

**Acceptance criteria**
- Before rasterising, the compiler reads the `viewBox` or `width`/`height`
  attributes from the generated SVG element to determine the natural aspect
  ratio of the map.
- The output PNG is sized so that its longer dimension is at most 2048 px and
  the aspect ratio matches the SVG exactly; neither dimension is fixed at a
  constant (e.g. 1024 x 1024).
- Rasterisation uses the browser canvas API (`drawImage` on a `<canvas>`);
  no external image-conversion library is required.
- The canvas is created and discarded in memory; it is never appended to the
  visible document.

### US-4.6 Support `include` directives in text-mapper blocks
**As a** vault owner  
**I want** `include <terrain-file>` directives inside text-mapper blocks to
resolve correctly  
**So that** maps that reference shared terrain libraries (gnomeyland, traveller,
apocalypse, etc.) compile without error.

**Acceptance criteria**
- When the installed `text-mapper` plugin is the engine, terrain files are
  resolved from the plugin's own directory
  (`.obsidian/plugins/text-mapper/`) via Obsidian's `Vault` adapter so that
  users benefit from any terrain updates bundled with the plugin.
- When the fallback bundled parser is used, the compiler supplies the terrain
  files that were bundled alongside the fallback parser source.
- An `include` that references a file not found in either location logs a
  warning and continues rendering without that terrain definition.
- All four standard terrain libraries (`gnomeyland`, `apocalypse`,
  `traveller`, `default`) are resolvable in both code paths.

### US-4.7 Deduplicate identical text-mapper renders across files
**As a** vault owner  
**I want** a text-mapper block that appears in more than one source file to
produce only one PNG in the output  
**So that** the assets directory is not filled with duplicate images.

**Acceptance criteria**
- The content hash of each block's source text is used as the deduplication
  key, consistent with the general asset deduplication described in the asset
  handling user stories.
- A second occurrence of the same block in the compilation tree reuses the
  image reference produced for the first occurrence and does not trigger a
  second render call.
- The final report (US-6.2) includes the count of deduplicated text-mapper
  renders.

## Epic 5 — Obsidian control commands

### US-5.1 Remove Obsidian tool control commands
**As a** vault owner  
**I want** Obsidian plugin control blocks and commands to be stripped from the
compiled output  
**So that** the exported document contains only content.

**Acceptance criteria**
- Blocks such as `meta-bind-embed`, `leaflet`, `calendarium`,
  `compressed-json` and similar tool directives are removed.
- Dataview and SerializedQuery fenced code blocks are **stripped entirely** from
  the compiled output. Because the compiler cannot execute Dataview queries at
  compile time, no expansion is attempted and no replacement content is inserted.
- Dataview Serializer plugin commands and generated markers are removed from
  the compiled output rather than emitted as content.
- No plugin-specific markup remains in visible output.

## Epic 6 — Output quality

### US-6.1 Auto-generated headings
**As a** reader  
**I want** each included file to receive a sensible heading derived from its
filename  
**So that** the structure of the original vault is visible.

**Acceptance criteria**
- The heading level is determined by the **count of dot-separated segments** in
  the numeric prefix, not by the specific numbers: one segment (`1.0`, `2.0`,
  `10.0`) → h1; two segments (`1.1`, `3.2`) → h2; three or more segments
  (`1.1.1`, `2.3.4`) → h3 (capped at h3).
- An unnumbered filename receives a level-2 heading by default.
- If the first line of an included file is itself a heading, that line is
  removed and replaced by the autogenerated heading from the filename.

### US-6.2 Reporting and statistics
**As a** vault owner  
**I want** a summary after compilation  
**So that** I can verify success and diagnose missing files.

**Acceptance criteria**
- Reports totals for processed files, copied assets, deduplicated references,
  missing files, rendered maps and deduplicated maps.

## Epic 7 — Obsidian plugin delivery

### US-7.1 Deliver the compiler as an Obsidian.md plugin
**As an** Obsidian user  
**I want** the vault compiler to be available as an Obsidian.md community
plugin  
**So that** I can compile the current vault without leaving Obsidian.

**Acceptance criteria**
- The compiler is packaged as a standard Obsidian plugin with `main.js`,
  `manifest.json`, and plugin settings.
- Plugin commands are available from the command palette to run a compilation.
- Plugin settings let the user choose the vault-relative starting file and output
  file paths.
- Plugin settings include an option to disable TextMapper rendering.
- Compiled output and the `assets/` folder are written using Obsidian's vault
  and file APIs.
- Long-running compilation and TextMapper rendering show progress or status
  messages inside Obsidian.

### US-7.2 Context-menu compilation
**As an** Obsidian user  
**I want** to right-click a markdown file and compile starting from that file  
**So that** I can avoid manually configuring the starting file first.

**Acceptance criteria**
- A file explorer context-menu item is available for markdown files.
- Selecting it opens the export-path prompt (US-7.3) with the chosen file
  pre-set as the starting file and the configured output path pre-filled.
- The selected starting file is **not** saved to plugin settings; the
  context-menu action is a one-shot compile that does not change the
  default starting file stored in settings.

### US-7.3 Prompt for export path on context-menu compilation
**As an** Obsidian user  
**I want** context-menu compilation to ask for the export folder and filename
before running  
**So that** each compile can choose its destination without changing global
settings first.

**Acceptance criteria**
- Starting from the context menu opens a prompt with output folder and
  filename fields.
- Fields default to the preset output folder and filename.
- Confirming the prompt starts compilation using those values for this run
  only; the values are **not** persisted to plugin settings.
- Cancelling the prompt does not start compilation.

## Epic 8 — Data safety and failsafes

### US-8.1 Never alter source vault files
**As a** vault owner  
**I want** compilation to be strictly read-only with respect to the source vault  
**So that** running the plugin can never damage or modify my original files.

**Acceptance criteria**
- The plugin only reads vault files during compilation.
- The plugin writes only to the configured compiled master file and its
  `assets/` directory.
- A preflight validation fails compilation rather than writing partial output if
  a source file cannot be read safely.
- No temporary or generated file is written into the source vault unless it is
  the explicitly configured output or assets path.

### US-8.3 Output contains only portable links
**As an** Obsidian user
**I want** every link in the compiled file to point only to copied assets,
external websites, or anchor targets in the compiled output
**So that** the compiled document remains portable after being moved or shared.

**Acceptance criteria**
- Links that point at other vault files are rewritten to anchors pointing at
  the first embedded instance of the target file.
- A link whose target file exists in the vault but is **not embedded anywhere**
  in the compiled document is replaced with an HTML comment
  `<!-- Warning: link target 'X' not embedded in compiled output -->` and a
  `WarningDetail` is recorded (file + line of the originating source file).
- Missing links (target file does not exist at all) are reported as warnings
  rather than left as vault links.
- A sanity test asserts every remaining markdown link uses `#`, `assets/`,
  `http://`, `https://`, or `mailto:` destinations.

### US-8.4 Write warnings to a timestamped logfile
**As an** Obsidian user
**I want** compiler warnings collected in a separate timestamped file
**So that** I can review unresolved references after compilation.

**Acceptance criteria**
- The logfile is named `warnings_YYYYMMDD_HHMM.md`.
- Each entry contains the warning, original link, and source location.
- The source location **always refers to the original vault file** in which the
  link or embed was written — never to the compiled output document.  The
  filename is the vault-relative path of that source file (e.g.
  `Calendar/session-01.md`), and the line number is the 1-based line within
  that source file.
- Because some warnings are detected in a post-processing pass that runs over
  the already-assembled output (e.g. `convertLinks`, `verifyOutputLinks`), the
  compiler must preserve provenance — the originating vault file and line —
  throughout the pipeline so it is available when those passes emit warnings.
  A warning entry must never record `compiled-output` or a line number that
  refers to a position in the merged document.

### US-8.2 Handle missing or unreadable inputs safely
**As a** vault owner  
**I want** missing or unreadable files to be reported without aborting the whole
compilation  
**So that** one bad reference cannot destroy the output.

**Acceptance criteria**
- Missing includes produce `<!-- Warning: Missing include: filename.md -->`.
- Unreadable files produce `<!-- Warning: Unreadable file: filename.md -->`.
- Compilation continues after these warnings.
- The final report lists all missing and unreadable references.

---

### US-7.1 Heading normalisation
**As a** vault owner  
**I want** an optional "Normalise headings" toggle in the plugin settings  
**So that** the compiled document has a properly nested heading hierarchy derived
from the filename-based numbering of each embedded file, not from the arbitrary
heading levels authors used inside individual files.

**Acceptance criteria**

**Toggle**
- The feature is off by default. When off, all existing behaviour is unchanged.

**Depth from filename prefix (absolute)**
- When enabled, the numeric prefix of an embedded file's filename determines
  the depth that file occupies in the compiled output. Leading zeros are
  stripped before counting (e.g. `01.03.02` = 3 segments = depth 3).
  - `1 Title.md` → depth 1. `1.3 Title.md` → depth 2. `1.3.2 Title.md` → depth 3.
  - This depth is absolute: it applies regardless of which file performs the
    embed. A file with a 3-segment prefix always compiles at depth 3, even
    when embedded from within a depth-1 file.
  - Files without a numeric prefix are the exception: they receive
    `parent_depth + 1` (relative to whichever file embeds them).

**Root file**
- The entry-point file's own headings are treated as level 1, anchoring the
  whole compiled tree.

**Heading replacement (option b)**
- The file's first heading is removed and replaced by a filename-derived
  heading at `prefix_depth` level (the numeric prefix and `.md` extension
  are stripped from the filename to form the heading text).
- All remaining headings in the file are shifted by the offset
  `prefix_depth − original_first_heading_level`, preserving their relative
  depth relationship to one another.
- If the file contains no headings, the text is included as-is with no
  injected heading.

**Recursive embedding**
- Normalisation is applied at every level of embedding. Each file uses its
  own prefix to determine its depth (or parent+1 if unprefixed).
- A section embed (`![[file.md#Heading]]`) normalises headings relative to
  the **embedding context**: the section's headings are shifted so the
  shallowest maps to `embedding_file_depth + 1`. The target file's own
  prefix is not consulted, because only a slice of the file is included and
  there may be no file-level heading to replace.

**Depth clamping**
- Any heading that would fall below depth 1 or above depth 6 after
  normalisation is clamped to the nearest valid level (1 or 6).
- Clamping in either direction records a `WarningDetail` and emits a
  comment in the compiled output at the point of the affected heading.
- Upward clamping (floor) applies when a prefixed file's absolute depth is
  shallower than `parent_depth + 1` (a "heading inversion"). The file is
  placed at `parent_depth + 1` instead, preventing structure violations.

**Interaction with auto-heading (US-6.1)**
- When both features are active, the auto-heading and the normalisation
  heading are the same operation: a single filename-derived heading at
  `prefix_depth` (or the clamped depth). No double heading is inserted.

**Out of scope (for now)**
- Renumbering or rewriting the numeric prefix text in headings.
- Changing the filename-based numbering convention itself.
