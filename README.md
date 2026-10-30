# Obsidian Vault Compiler

Obsidian Vault Compiler is an **Obsidian community plugin** that compiles a
selected Obsidian vault into a single portable markdown document. It embeds
referenced markdown files, copies and deduplicates assets, renders TextMapper
diagrams to PNG, and keeps navigation working through anchor links.

## Status

This repository currently contains the project specification, architecture notes,
quality gates, and documentation. Implementation should follow `AGENTS.md`.

## Important documentation

- `AGENTS.md` — mandatory instructions and entry point for coding agents.
- `docs/user-stories/userstories.md` — authoritative product requirements.
- `docs/technical/dependencies.md` — build and runtime dependencies.
- `docs/technical/tests.md` — quality gates and test plan.

## Repository layout

```text
src/                 # Plugin source code
tests/               # Test fixtures and automated tests
docs/                # Human-facing project documentation
development/         # Decisions, audits, ticket archive (new work: GitHub Issues)
Example Vault/  # Example Obsidian vault for development and smoke tests
```

## Scope

The compiler runs inside Obsidian against the open vault and must be read-only
with respect to source vault files. It compiles from a configurable starting
markdown file, defaulting to `index2compile.md`, and writes one master markdown
file plus an adjacent `assets/` directory.

Core features:

- Recursive markdown embedding.
- Nested Table of Contents expansion.
- Asset copying with deduplication.
- Absolute, relative and bare “magic” link resolution.
- Conversion of in-text links to anchor links.
- Filename-derived headings.
- TextMapper diagram rendering to PNG.
- Removal of Obsidian plugin control command fences.
- Reporting and statistics.

## Safety

The plugin must never modify files in the source vault except the explicitly
configured output and assets paths. Tests and manual smoke tests verify source
file hashes before and after compilation.

## Development

See `AGENTS.md` for the full Obsidian plugin development workflow, build
commands, project structure, release process, and quality requirements.

Quick start:

```bash
npm install
npm run dev
```

Then load the plugin from `src/` build output in the example vault under
`Example Vault/.obsidian/plugins/obsidian-vault-compiler/`.

## License

This project is released into the public domain under The Unlicense. See
`LICENSE`.

Third-party components such as Obsidian and `obsidian-text-mapper` retain their
own licenses.
