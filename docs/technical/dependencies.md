# Dependencies for the Obsidian Vault Compiler Plugin

This file lists the dependencies, build tools and runtime support needed to
implement the `userstories.md` compiler as an **Obsidian community plugin**.

## 0. Obsidian plugin prerequisite for TextMapper support

| Plugin | Purpose | Required |
|---|---|---|
| `obsidian-text-mapper` (community plugin by modality) | Provides the TextMapper parser and terrain resource definitions used to render text-mapper code blocks to PNGs | Yes, required for core TextMapper rendering |

When this plugin is installed in the same vault, the compiler may reuse its
bundled parser and resource files (`default.txt`, `gnomeyland.txt`,
`apocalypse.txt`, `traveller.txt`). No separate `text-mapper` npm installation
is required.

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
| Node `path` / `crypto` (via Electron) | Path normalization and SHA-256 hashing for deduplication | Recommended on desktop |
| Web `URL` / `fetch` | Reserved for external links (left untouched) | No |

## 4. TextMapper diagram support (core feature)

TextMapper rendering can be implemented in two ways.

### Option A — Pure JavaScript rendering (recommended for plugin)
| Dependency | Purpose | Required |
|---|---|---|
| Bundled `text-mapper` JavaScript parser/renderer | Parse TextMapper code into SVG | Yes (core feature) |
| Browser/Electron SVG-to-PNG conversion (e.g. Canvas, `html-to-image`, or OffscreenCanvas) | Convert generated SVG into PNG without Node-only tools | Yes (core feature) |

### Option B — External Node rendering pipeline (not required; fallback only)
| Dependency | Purpose | Required |
|---|---|---|
| `text-mapper` npm package | Parse/render TextMapper to SVG | Yes (core feature) |
| `rsvg-convert`, Inkscape, ImageMagick, or another SVG-to-PNG converter | Convert SVG to PNG | Yes (core feature) |
| A Node subprocess invocation from the plugin | Run the rendering pipeline on desktop | Desktop only |

Notes:
- Mobile builds should avoid Node-only subprocesses.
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
| Vitest or Jest | Unit tests for parsing, slugification, path resolution and deduplication | Recommended |
| Obsidian plugin test harness / manual vault smoke tests | Validate vault API calls and file output | Recommended |
| Playwright or manual browser checks | Optional visual validation of generated PNGs | Optional |

## 7. Summary

Minimum plugin build:
- Node.js 16+
- TypeScript + esbuild
- `obsidian` package

Full feature set additionally needs:
- Bundled TextMapper parser and an SVG-to-PNG strategy for TextMapper diagrams
- JSON cache support for deterministic TextMapper rendering

No external Python dependencies are required for the Obsidian plugin version.
