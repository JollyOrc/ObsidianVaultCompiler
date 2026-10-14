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
- The starting file may be selected through Obsidian's file picker.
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
- Circular references are detected and recorded as HTML comments:
  `<!-- Circular dependency avoided: file.md -->`.
- A file is embedded again only when required by the source/ToC order.

### US-1.3 Nested ToC expansion
**As a** vault owner  
**I want** a list of markdown links inside a file to be treated as a new Table
of Contents and imported in order  
**So that** section-level indexes are expanded automatically.

**Acceptance criteria**
- Any bullet or numbered list whose items are markdown links is interpreted as an
  embed list.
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

### US-2.4 Handle spaces and special characters in asset paths
**As a** vault owner  
**I want** asset references with spaces or non-standard characters to be
written safely in the compiled markdown  
**So that** links remain valid in the exported document.

**Acceptance criteria**
- Filenames containing spaces are referenced with `%20` substitutions in the
  compiled markdown.
- Other non-standard characters are safely encoded in output references.
- The copied asset filenames on disk retain their original names.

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

## Epic 4 — TextMapper diagrams

### US-4.1 Render text-mapper blocks as PNGs
**As a** vault owner  
**I want** text-mapper code blocks to be rendered to PNG and treated like any
other embedded media  
**So that** diagrams survive the compilation process.

**Acceptance criteria**
- Blocks fenced as ` ```text-mapper ` are detected.
- Rendering uses the `obsidian-text-mapper` plugin installed in the same vault,
  including its bundled parser and terrain resource files.
- Each unique block is rendered once; identical blocks reuse the same PNG.
- Rendered PNGs are stored under `assets/textmapper/`.
- If `obsidian-text-mapper` is missing, disabled, or a block cannot be
  rendered, the block is replaced with a placeholder line plus a warning
  comment.

## Epic 5 — Obsidian control commands

### US-5.1 Remove Obsidian tool control commands
**As a** vault owner  
**I want** Obsidian plugin control blocks and commands to be stripped from the
compiled output  
**So that** the exported document contains only content.

**Acceptance criteria**
- Blocks such as `meta-bind-embed`, `leaflet`, `calendarium`,
  `compressed-json` and similar tool directives are removed.
- Dataview/SerializedQuery sections are expanded into their embedded content
  rather than left as directives.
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
- The heading level follows the numeric prefix of the filename (for example
  `1.0` -> h1, `1.1` -> h2, `1.1.1` -> h3).
- An unnumbered filename receives a level-2 heading by default.
- If the first line of an included file is itself a heading, that line is
  removed and replaced by the autogenerated heading from the filename.

### US-6.2 Reporting and statistics
**As a** vault owner  
**I want** a summary after compilation  
**So that** I can verify success and diagnose missing files.

**Acceptance criteria**
- Reports totals for processed files, copied assets, deduplicated references,
  missing files, rendered maps and cleaned-up intermediates.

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
- Selecting it sets that file as the compilation starting file.
- Compilation then runs using the configured output and settings.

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
- Confirming the prompt saves those values and starts compilation.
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

### US-8.3 Output contains only portable links\n**As an** Obsidian user  \n**I want** every link in the compiled file to point only to copied assets,\nexternal websites, or anchor targets in the compiled output  \n**So that** the compiled document remains portable after moved or shared.\n\n**Acceptance criteria**\n- Links that point at other vault files are rewritten to anchors pointing at\n  the first embedded instance of the target file.\n- Missing links are reported as warnings rather than left as vault links.\n- A sanity test asserts every remaining markdown link uses `#`, `assets/`,\n  `http://`, `https://`, or `mailto:` destinations.\n\n### US-8.4 Write warnings to a timestamped logfile\n**As an** Obsidian user  \n**I want** compiler warnings collected in a separate timestamped file\n**So that** I can review unresolved references after compilation.\n\n**Acceptance criteria**\n- The logfile is named `warnings_YYYYMMDD_HHMM.md`.\n- Each entry contains the warning, original link, and source location.\n- The source location includes the input filename and line number.\n\n### US-8.2 Handle missing or unreadable inputs safely
**As a** vault owner  
**I want** missing or unreadable files to be reported without aborting the whole
compilation  
**So that** one bad reference cannot destroy the output.

**Acceptance criteria**
- Missing includes produce `<!-- Warning: Missing include: filename.md -->`.
- Unreadable files produce `<!-- Warning: Unreadable file: filename.md -->`.
- Compilation continues after these warnings.
- The final report lists all missing and unreadable references.
