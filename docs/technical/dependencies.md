# Dependencies for the Obsidian Vault Compiler Plugin

This file lists the dependencies, build tools and runtime support needed to
implement the `userstories.md` compiler as an **Obsidian community plugin**.

## 0. Obsidian plugin prerequisite for TextMapper support

| Plugin | Purpose | Required |
|---|---|---|
| Text Mapper (plugin id `text-mapper`, by Michael Hansen, github.com/modality, MIT; v1.1.0 in the example vault) | Draws every TextMapper map of the compiled document (US-4.2) | Yes for maps; without it, maps become placeholders (US-4.2 AC-5) |

Since v0.14.0 the compiler calls this plugin's code-block processor; it
bundles no TextMapper code and no terrain files of its own.

## 1. Core Obsidian plugin dependencies

| Dependency | Purpose | Required |
|---|---|---|
| `obsidian` | Obsidian plugin API: vault/file access, metadata/cache, commands, settings, notices, modal file pickers | Yes |
| Plugin manifest (`manifest.json`) | Declares plugin id, name, version, minimum Obsidian version and mobile compatibility | Yes |
| `obsidian` API styles (`styles.css`, optional) | Plugin styling and progress notices | No |

## 2. Build and development tools

Every version in `plugin/package.json` is exact, and `npm ci` installs
exactly the lock file (US-7.6 AC-5, #143). The shared tools have the versions
of the sibling plugins Game Card Creator and Obsidian2Typst.

| Tool | Version | Purpose |
|---|---|---|
| Node.js | 22.13 or later | Build, bundle and test (eslint 10 needs ^22.13; vitest 5 ^22.12) |
| npm | with Node | Package management (`npm ci`) |
| `typescript` | 5.9.3 | Type check (`npm run typecheck`) |
| `esbuild` | 0.28.2 | Bundler (produces `main.js` and `main.meta.json`) |
| `eslint`, `@eslint/js` | 10.12.0, 10.0.1 | Lint (`npm run lint`) |
| `typescript-eslint` | 8.71.2 | TypeScript rules for ESLint |
| `globals` | 17.13.0 | Browser and Node globals for the ESLint config |
| `prettier` | 3.9.10 | Formatting, checked in `npm run lint` (`.prettierrc.json` as the siblings'; Markdown and documents left as written) |
| `vitest` | 5.0.5 | Test runner (section 6) |
| `obsidian` | 1.14.4 | Type definitions of the Obsidian API |
| `@types/node` | 22.20.5 | Type definitions of Node |
| Git | any | Version control and the release workflow |

`eslint-plugin-obsidianmd` was dropped on 2026-12-02: no version installs with
eslint 10, and none of its rules were switched on
([#147](https://github.com/JollyOrc/ObsidianVaultCompiler/issues/147)).
An upgrade changes the bundle's bytes; its sha256 is recorded and the
difference classified (SCAR-042; US-7.6 AC-6).

## 3. Plugin source/runtime modules

The compiler itself should be implemented in TypeScript/JavaScript and bundled
into `main.js`. It should avoid external runtime dependencies where possible.

<|constrain|> Module/API | Purpose | Required |
|---|---|---|
| Obsidian `Vault` / `TFile` / `TFolder` | Read source files and write output/assets | Yes |
| Obsidian `MetadataCache` / link resolution APIs | Resolve absolute, relative, alias and "magic" filenames consistently with Obsidian | Yes |
| Node `crypto` (via Electron) | SHA-256 hashing for asset and TextMapper deduplication | Recommended on desktop |
| Node `path` (via Electron) | Path normalization for asset filenames | Recommended on desktop |
| Web `URL` / `fetch` | Reserved for external links (left untouched) | No |

### Bundled runtime package (since #110, 2026-11-07)

| Package | Purpose | Licence | How it ships |
|---|---|---|---|
| `yaml` 2.9.1, exact (`npm install --save-exact`), YAML 1.2 | Reads a note's frontmatter and writes the `o2t-entry` block in the fixed form `stringify(value, {nullStr: ''})` (US-9.1 AC-6). The block's reader, Obsidian2Typst, uses the same package and version, so writer and reader cannot disagree. | ISC (copyright Eemeli Aro) | Bundled into `main.js`. Its copyright and permission notice is the `banner` of `esbuild.config.mjs`, read from `node_modules/yaml/LICENSE`, so it heads every `main.js`, minified or not (SCAR-036). |

Measured on 2026-11-07 (SCAR-042): the production `main.js` grew from
60,747 to 162,730 bytes with this package. The ISC licence permits use under
the plugin's Unlicense as long as the notice travels with the code. The
notice holds the author's e-mail address; it is inside `main.js`, which is
not tracked and ships only inside the release zip.

**Licence check at release (US-7.6 AC-4, #142, SCAR-036).** The production
bundle writes its metafile to `plugin/main.meta.json` (git-ignored).
`npm run release` reads from it the packages the bundle really holds, reads
each one's own `package.json`, and stops (exit 1, nothing written) on a
package with no licence or a licence not on the allowed list: MIT, ISC,
BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD (owner, 2026-12-02); an SPDX
`OR` needs one allowed licence, `AND` needs all. Each problem is one line,
`release: <name> <version> has the licence <licence>, not on the allowed
list`. The check (`plugin/licences.mjs`) is a copy of Game Card Creator's
`build/licences.mjs`. Measured 2026-12-02: the bundle holds `yaml` 2.9.1,
ISC, and nothing else.

## 4. TextMapper diagram support (core feature)

### How maps are drawn (v0.14.0, decided 2026-10-27)

| Step | What happens |
|---|---|
| Engine | `app.plugins.plugins['text-mapper']` (installed and enabled). Missing → placeholder per map and one notice (US-4.2 AC-5). |
| Drawing | `processMarkdown(source, div, { docId, addChild })` on a `div` that is never attached; the plugin draws one `<svg>` into it at once. Read from the plugin's v1.1.0 `main.js`; to be confirmed in Obsidian by M14. |
| Terrain | The plugin always adds its built-in Gnomeyland and Apocalypse definitions; `include` lines are ignored (US-4.6). They come *after* the map source and the last definition wins, so a map's own `default attributes`, `glow` and `label` lines, and types named like built-in ones (`red`), have no effect (measured 2026-10-31 in Node, SCAR-037). |
| Changes to the plugin's SVG | Background `rect` removed (transparent PNG); `font-family` from the "Map font" setting or Obsidian's note font list (plus `sans-serif` when no generic family is listed) set on the root; the `@font-face` rules Obsidian defines for those families embedded as `data:` URLs in a `<style>` (US-4.2 AC-4, US-4.8). |
| Tidy labels (US-4.9) | With "Tidy map labels" on, the compiler also removes the plugin's coordinates group and rewrites its label groups (centred, wrapped lines) in the returned SVG; it relies on the shape of Text Mapper v1.1.0's output and skips a map with a notice when that shape differs. |
| Map directives (US-4.10, v0.17.0) | A map line `# vault-compiler: no-outlines no-glow` (a comment, which the plugin skips) makes the compiler remove the plugin's `regions-` group and the glow texts of `labels-` and `path-labels-` from the returned SVG; the same shape check and notice as for tidy labels. |
| Fonts | Read once per compile from Obsidian's style sheets; files such as Inter's `public/fonts/*.woff2` are read with `fetch` (works inside Obsidian: M14 retest, 2026-10-27). PNG names carry a font key (US-4.8 AC-6). |
| PNG | `XMLSerializer` → `<img>` → canvas → PNG, longer side 2048 px (US-4.4, US-4.5). No Node.js file access, no temp files; works on mobile. |
| Licence | Nothing from the plugin is copied or bundled. |

### History
- Until v0.13.0 the compiler bundled the npm package `text-mapper` 0.1.10
  (`codeberg.org/devurandom/text-mapper.js`; AGPL-3.0-or-later with CC-BY-SA-4.0
  and CC0-1.0 parts) and four terrain files, and rendered through Node's `fs`
  with temp files (desktop only). Its maps had a cream background, no hex
  outlines, a serif font and labels like `Fog Mantle|Fog Mantle`. Removed in
  v0.14.0 (T-4.2-B); US-4.3 (bundled fallback parser) was withdrawn.
  The release zips v0.10.0 to v0.13.0, which carried that package, were
  withdrawn on 2026-10-30 (#89, SCAR-036): the Unlicense cannot carry AGPL
  or CC-BY-SA code. Since v0.14.0 `main.js` is built from `plugin/src` only.
- Option B of ADR-011 (external Node rendering) stays rejected.

## 5. Cache and state

| Dependency/API | Purpose | Required |
|---|---|---|
| JSON file in the vault (e.g. `.vault_compiler_cache.json`) | Persist TextMapper render cache and hashes | Recommended |
| `localStorage` or plugin settings data | Store user preferences and temporary state | Optional |

## 6. Testing and quality tools

| Tool | Purpose | Required |
|---|---|---|
| `vitest` 5.0.5 | Runs all tests (`plugin/vitest.config.ts`, 30 s per test), as in the sibling plugins (US-7.6, #144) | Yes |
| Obsidian plugin test harness / manual vault smoke tests | Validate vault API calls and file output | Recommended |
| Playwright or manual browser checks | Optional visual validation of generated PNGs | Optional |

## 7. Summary

Minimum plugin build:
- Node.js 22.13 or later
- the exact versions of `plugin/package.json` (`npm ci`)

Maps additionally need the Text Mapper community plugin installed and enabled
in the vault. The plugin's one runtime npm package, `yaml`, is bundled into
`main.js` (section 3).
