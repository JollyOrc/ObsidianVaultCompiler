import esbuild from 'esbuild';
import process from 'process';
import { builtinModules } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';

// US-9.1 | AC-6 (SCAR-036): the bundled `yaml` package is ISC-licensed; its
// copyright and permission notice must appear in every copy, so it heads
// main.js — the only file Obsidian installs — and survives minification.
const yamlLicence = readFileSync(new URL('./node_modules/yaml/LICENSE', import.meta.url), 'utf8').trim();
const banner = `/*\nThis plugin bundles yaml 2.9.1 (https://github.com/eemeli/yaml), ISC licence:\n\n${yamlLicence}\n*/`;

const prod = process.argv[2] === 'production';

const context = await esbuild.context({
  entryPoints: ['src/main.ts'],
  bundle: true,
  external: [
    'obsidian',
    'electron',
    '@codemirror/autocomplete',
    '@codemirror/collab',
    '@codemirror/commands',
    '@codemirror/language',
    '@codemirror/lint',
    '@codemirror/search',
    '@codemirror/state',
    '@codemirror/view',
    '@lezer/common',
    '@lezer/highlight',
    '@lezer/lr',
    ...builtinModules,
  ],
  format: 'cjs',
  target: 'es2021',
  loader: { '.txt': 'text' },
  logLevel: 'info',
  sourcemap: prod ? false : 'inline',
  treeShaking: true,
  outfile: 'main.js',
  minify: prod,
  banner: { js: banner },
  // US-7.6 | AC-4 (#142): the inputs of the bundle, for the release's licence check.
  metafile: true,
});

if (prod) {
  const result = await context.rebuild();
  // US-7.6 | AC-4 (#142): release.mjs reads the packages the bundle really
  // holds from this file (git-ignored, like main.js).
  writeFileSync('main.meta.json', JSON.stringify(result.metafile));
  process.exit(0);
} else {
  await context.watch();
}
