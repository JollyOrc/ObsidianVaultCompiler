# Dependencies for the Obsidian Vault Compiler Plugin

This file lists the dependencies, build tools and runtime support needed to
implement the `userstories.md` compiler as an **Obsidian community plugin**.

## 0. Obsidian plugin prerequisite for TextMapper support

| Plugin | Purpose | Required |
|---|---|---|
| Text Mapper (plugin id `text-mapper`, by Michael Hansen, github.com/modality; v1.1.0 in the example vault) | Intended source of the TextMapper parser and terrain files (US-4.2) | Intended; **not used by the code today** (see §4, "Current state") |

The intended design (US-4.2, US-4.3) reuses this plugin's parser and resource
files (`default.txt`, `gnomeyland.txt`, `apocalypse.txt`, `traveller.txt`) and
needs no `text-mapper` npm package. The code does not do this yet; §4 records
what it really uses.

## 1. Core Obsidian plugin dependencies

| Dependency | Purpose | Required |
|---|---|---|
| `obsidian` | Obsidian plugin API: vault/file access, metadata/cache, commands, settings, notices, modal file pickers | Yes |
| Plugin manifest (`manifest.json`) | Declares plugin id, name, version, minimum Obsidian version and mobile compatibility | Yes |
| `obsidian` API styles (`styles.css`, optional) | Plugin styling and progress notices | No |

## 2. Build and development tools

| Tool | Purpose | Required |
|---|---|---|
| Node.js 16+ | Build, bundle and test the plugin | Yes |
| npm or yarn | Package management | Yes |
| TypeScript | Type-safe plugin source code | Recommended |
| esbuild | Standard Obsidian plugin bundler (produces `main.js`) | Recommended |
| Git | Version control and plugin release workflow | Recommended |
| ESLint / Prettier | Code quality and formatting | Optional |

### Example install (development)
```bash
npm install --save-dev typescript esbuild obsidian
npm install --save-dev @types/node
```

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

## 4. TextMapper diagram support (core feature)

### Current state (measured 2026-10-27, v0.10.0)

| Item | What the code does |
|---|---|
| Parser and renderer | npm package `text-mapper` **0.1.10** (`codeberg.org/devurandom/text-mapper.js`, by Dennis Schridde and Alex Schroeder), declared in `plugin/package.json` `dependencies` and bundled into `main.js` by esbuild. `plugin/src/textmapper.ts` calls its `parseFile` and `renderFile`. |
| Licence | The package is `AGPL-3.0-or-later AND CC-BY-SA-4.0 AND CC0-1.0`; the plugin is `Unlicense`. Bundling AGPL code into a distributed `main.js` needs a licence decision before a public release. |
| Terrain files | `plugin/resources/*.txt` are byte-identical copies of `node_modules/text-mapper/resources/*.txt` (same four files). |
| Installed plugin | Not used as the engine. The code only adds `<configDir>/plugins/obsidian-text-mapper` to the include search path; the installed plugin's folder is `text-mapper`, so that path never exists. |
| Runtime | Desktop only: uses `window.require('fs' / 'os' / 'path')`, writes the block, the SVG and the terrain files to the OS temp directory, then rasterises with a canvas. This contradicts US-4.4 and ADR-011, and the temp resource folder is not deleted. |

Gaps against US-4.2 to US-4.4 are tracked as T-4.2-GAP in the ticket backlog.
The tables below describe the intended design.

TextMapper rendering can be implemented in two ways.

### Option A — Pure JavaScript rendering (recommended for plugin)
| Dependency | Purpose | Required |
|---|---|---|
| Bundled `TextMapperParser` (from obsidian-text-mapper) | Parse TextMapper code into SVG via `parser.svg(element)` | Yes (core feature) |
| Installed `text-mapper` community plugin (preferred) | Runtime source of `TextMapperParser`; used when `app.plugins.plugins['text-mapper']` is available | Optional (preferred) |
| Browser canvas API (`drawImage`, `toDataURL`) | Rasterise SVG to PNG in-memory | Yes (core feature) |

**Bundled parser version:**
The bundled copy of `TextMapperParser` was taken from the obsidian-text-mapper
repository. Record the exact upstream version below when the copy is added:

| Item | Value |
|---|---|
| Upstream repository | Text Mapper Obsidian plugin by Michael Hansen (github.com/modality); exact repository to be confirmed when the parser is copied |
| Commit / release tag | *(not bundled yet — see "Current state" and US-4.3)* |
| Files copied | `src/parser.ts`, terrain resource files (`default.txt`, `gnomeyland.txt`, `apocalypse.txt`, `traveller.txt`) |
| Location in plugin | `plugin/src/textmapper-parser.ts`, `plugin/resources/` |

### Option B — External Node rendering pipeline (DEPRECATED — rejected by ADR-011)
| Dependency | Purpose | Required |
|---|---|---|
| `text-mapper` npm package | Parse/render TextMapper to SVG | Yes (core feature) |
| `rsvg-convert`, Inkscape, ImageMagick, or another SVG-to-PNG converter | Convert SVG to PNG | Yes (core feature) |
| A Node subprocess invocation from the plugin | Run the rendering pipeline on desktop | Desktop only |

Notes:
- **This approach is rejected.** ADR-011 mandates in-memory DOM-based rendering
  with no Node.js filesystem access, so that the plugin remains mobile-compatible
  and leaves no temp files on disk. *(Measured 2026-10-27: the `text-mapper` npm
  package is still a runtime dependency and the renderer still uses Node file
  access; see "Current state".)*
- If rendering dependencies are unavailable, the plugin must preserve the
  original code block and emit a warning.

## 5. Cache and state

| Dependency/API | Purpose | Required |
|---|---|---|
| JSON file in the vault (e.g. `.vault_compiler_cache.json`) | Persist TextMapper render cache and hashes | Recommended |
| `localStorage` or plugin settings data | Store user preferences and temporary state | Optional |

## 6. Testing and quality tools

| Tool | Purpose | Required |
|---|---|---|
| Node.js `node:test` (built-in) | Unit and integration tests — no additional test runner needed | Yes |
| Obsidian plugin test harness / manual vault smoke tests | Validate vault API calls and file output | Recommended |
| Playwright or manual browser checks | Optional visual validation of generated PNGs | Optional |

## 7. Summary

Minimum plugin build:
- Node.js 16+
- TypeScript + esbuild
- `obsidian` package

Full feature set additionally needs:
- Bundled `TextMapperParser` source (from obsidian-text-mapper) with terrain resource files
- Browser canvas API for SVG-to-PNG rasterisation (available in both desktop and mobile Obsidian)
- JSON cache support for deterministic TextMapper rendering

Intended: the `text-mapper` npm package is **not** a dependency; the parser is
sourced directly from the community plugin or from the bundled copy. Today it
**is** a dependency (see §4, "Current state").

No external Python dependencies are required for the Obsidian plugin version.
