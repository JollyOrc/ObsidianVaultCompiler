# Obsidian Vault Compiler

> [!WARNING]
> **Abandoned (2026-12-12).** This plugin is no longer developed. It has been merged, together with
> its sibling plugins, into **[RPG Publisher](https://github.com/JollyOrc/rpg-publisher)**: please use
> that plugin and report issues there. This repository stays online for reference only.

An [Obsidian](https://obsidian.md) community plugin that compiles notes of the
open vault into **one portable markdown document** plus an `assets/` folder.
It starts from a note whose list of links works as a table of contents,
imports every linked note in order (recursively), copies images and other
files once, turns links between notes into anchor links, and draws hex maps
of the Text Mapper community plugin as PNG images.

This plugin was created as an excercise to learn how to use AI agents for 
coding. None of the code was written by hand. I am not a developer - use this
at your own discretion.

## Features

- **Table-of-contents compilation:** any list made only of links to notes
  (`[[Note]]` or `[text](Note.md)`) is replaced by the notes themselves;
  `![[Note]]` and `![[Note#Heading]]` embeds are expanded the same way.
- **Headings:** every imported note gets a heading from its file name; with
  "Normalise headings" on, numbered file names (`1.3.2 Magic.md`) set the
  heading level and all headings nest correctly.
- **Assets:** embedded images, PDFs and other files are copied once into
  `assets/` (duplicates are shared, name clashes get `_1`, `_2` …).
- **Links:** links to compiled notes become anchors in the document; missing
  targets are reported in a warnings file.
- **Clean output:** YAML frontmatter and plugin control blocks (Dataview,
  Meta Bind, Leaflet …) are removed; empty lines are tidied.
- **Hex maps:** `text-mapper` code blocks are drawn by the installed Text
  Mapper plugin and saved as transparent PNGs, optionally with centred,
  wrapped labels and without hex numbers.
- **Entry data:** notes marked by chosen properties keep them as
  `o2t-entry` or `o2t-details` blocks for the typesetting plugin
  Obsidian2Typst; notes that never made it into the book are listed.
- **Encounter lists:** an `[!encounter]` callout naming creatures becomes an
  `o2t-encounter` block with their properties, for prefilled encounter rows.
- **A compile target per starting note:** `compile-folder` and `compile-file`
  in the starting note (set with **Compile target…**) override the output for
  that note without touching the settings; `typst-preset` travels into the
  compiled note for Obsidian2Typst.
- **Safe:** the plugin only reads your notes; it writes only the output file,
  its `assets/` folder and a warnings file. The compile window says
  beforehand when an earlier output of the same name will be replaced.

## Manual

How to install and use the plugin: [`manual/manual.md`](manual/manual.md).

## Requirements

- Obsidian 1.6.6 or later (desktop or mobile; writing outside the vault needs
  the desktop app).
- For hex maps: the community plugin **Text Mapper** (id `text-mapper`),
  installed and enabled. It is used at run time and not bundled; without it,
  maps are left as placeholders.

## Installation

### From a release

1. Download `main.js`, `manifest.json` and `styles.css` from a release.
2. Put them into `<your vault>/.obsidian/plugins/obsidian-vault-compiler/`.
3. In Obsidian: *Settings → Community plugins*, enable **Obsidian Vault
   Compiler**.

### Build it yourself

Requires Node.js 22.13 or later.

```bash
cd plugin
npm ci
npm run build
```

`npm run build` type-checks, lints and runs the whole test suite before it
bundles `plugin/main.js`; it stops at the first failure and writes nothing
else. To copy the build into a vault, run `npm run deploy` with
`OBSIDIAN_PLUGIN_DIR` set:

```bash
OBSIDIAN_PLUGIN_DIR="/path/to/vault/.obsidian/plugins/obsidian-vault-compiler" npm run deploy
```

Without it, `npm run deploy` copies the build into the fixture vault
`tests/fixtures/basic-vault/`; open that folder as a vault in Obsidian to try
the plugin.

Other commands (run in `plugin/`): `npm test` (unit, fuzz and tooling tests,
with vitest), `npm run test:integration`, `npm run lint`, `npm run typecheck`,
and `npm run dev` (watch mode).

## Usage

- Ribbon icon or command **Compile vault…**: opens the compile window with
  the starting file, output folder and file name from the settings; it says
  what will be written or replaced before you click **Compile**.
- Command **Compile vault**: compiles at once with the settings, no window.
- File menu: **Compile vault from this file** on any note opens the compile
  window with that note as the starting file for this run.

### Settings

The settings tab has four sections, each with a reset to its defaults, and a
**Copy debug info** button for bug reports.

| Section | Setting | Meaning |
|---|---|---|
| Compile | Starting file | The note whose link list is the table of contents (default `index2compile.md`). |
| Compile | Output folder / Output filename | Where the compiled document goes; `assets/` is created next to it. A folder outside the vault works on desktop. |
| Maps | Enable TextMapper rendering | Draw `text-mapper` blocks as PNGs; its gear holds the two settings below. |
| Maps | Map font | Font for map labels; empty uses the font Obsidian shows your notes in. |
| Maps | Tidy map labels | Leave out hex numbers, centre labels and break long labels into lines. |
| Headings | Normalise headings | Set heading levels from numbered file names and nest all headings. |
| Entry data | Entry marker / exclude / image keys | Which notes become entries, which properties are left out, which name a picture to copy. |
| Entry data | Expect compiled folders | Notes in these folders that are not in the document are listed in the warnings file. |
| Entry data | Detail marker keys | Which notes get an `o2t-details` block, and with which properties. |
| Entry data | Encounter callout type | Which callout type is an encounter list (default `encounter`; empty: off). |

Every setting is described in the [manual](manual/manual.md#the-settings-tab).

## Bugs, ideas and contributions

Please use [GitHub Issues](https://github.com/JollyOrc/ObsidianVaultCompiler/issues):

- **Bug report** — something compiles wrong or the plugin fails. Include a
  few short notes that show it, the output you expected and the output you
  got.
- **Feature request** — a new behaviour, best with example notes and the
  compiled output you want.

Every change starts from an issue: it is written into the user stories with
examples, then tests, then code (see `CLAUDE.md`). Issues labelled
`needs-decision` wait for the behaviour to be decided; comments with examples
help there.

## Project documents

- `docs/user-stories/userstories.md` — the specification: every behaviour as a
  user story with acceptance criteria and examples.
- `docs/technical/tests.md` — quality gates and what each test file covers.
- `docs/technical/dependencies.md` — build and run-time dependencies.
- `scars/` — lessons learned during development, written to be reusable.
- `development/` — architecture decisions and the archive of tickets from
  before GitHub Issues (`development/tickets/README.md` maps them to issues).
- `releases/` — release notes per version.
- `CLAUDE.md`, `AGENTS.md` — the working rules this project was developed
  with, including AI-assisted development.

Examples in the documents refer to an example vault and book that are not
part of this repository.

## License

Released into the public domain under the [Unlicense](LICENSE).
