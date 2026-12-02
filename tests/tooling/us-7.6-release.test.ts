/**
 * US-7.6 AC-3 and the release side of AC-4 (G2, 2026-12-02): a release never
 * overwrites a released zip, writes the same bytes for the same files, and
 * runs the licence and private-word checks before it writes. Names chosen at
 * G2: `plugin/release-lib.mjs` exports `releaseRefusal(zipPath, exists)` and
 * `buildZip(entries)`. The real `releases/` folder is never touched: the run
 * test works in its own temporary copy (SCAR-047). Red until #141 (AC-3) and
 * #142 (AC-4 wiring).
 */

import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const pluginDir = fileURLToPath(new URL('../../plugin/', import.meta.url));
const lib = (): Promise<{
  releaseRefusal: (zipPath: string, exists: boolean) => string | null;
  buildZip: (entries: {name: string; data: Buffer}[]) => Buffer;
}> => import(join(pluginDir, 'release-lib.mjs'));
const sha = (data: Buffer): string =>
  createHash('sha256').update(data).digest('hex');

const entries = (): {name: string; data: Buffer}[] => [
  {name: 'main.js', data: Buffer.from('console.log("a");\n')},
  {name: 'manifest.json', data: Buffer.from('{"id":"x","version":"9.9.9"}\n')},
  {name: 'styles.css', data: Buffer.from('.x{}\n')},
];

describe('US-7.6 AC-3 (#141): a released version is never rebuilt', () => {
  it("an existing zip gives exactly the story's message", async () => {
    const {releaseRefusal} = await lib();
    assert.equal(
      releaseRefusal('releases/obsidian-vault-compiler-v0.27.0.zip', true),
      'release: releases/obsidian-vault-compiler-v0.27.0.zip exists; a released version is never rebuilt',
    );
  });

  it('a missing zip is no refusal', async () => {
    const {releaseRefusal} = await lib();
    assert.equal(
      releaseRefusal('releases/obsidian-vault-compiler-v0.28.0.zip', false),
      null,
    );
  });

  it('release.mjs, run on an existing zip, exits 1 and writes nothing', () => {
    // A private copy: plugin/*.mjs and the manifest beside an empty releases/.
    const temp = mkdtempSync(join(tmpdir(), 'vc-us76-release-'));
    try {
      const plugin = join(temp, 'plugin');
      const releases = join(temp, 'releases');
      mkdirSync(plugin);
      mkdirSync(releases);
      for (const name of readdirSync(pluginDir)) {
        if (/\.(mjs|json|css)$/.test(name) && name !== 'package-lock.json') {
          copyFileSync(join(pluginDir, name), join(plugin, name));
        }
      }
      const manifest = JSON.parse(
        readFileSync(join(plugin, 'manifest.json'), 'utf8'),
      );
      const zip = join(releases, `${manifest.id}-v${manifest.version}.zip`);
      writeFileSync(zip, 'already released');
      const before = readdirSync(releases).sort();

      const run = spawnSync(process.execPath, ['release.mjs'], {
        cwd: plugin,
        encoding: 'utf8',
      });

      assert.equal(run.status, 1, run.stdout + run.stderr);
      assert.match(run.stderr, /exists; a released version is never rebuilt/);
      assert.equal(readFileSync(zip, 'utf8'), 'already released');
      assert.deepEqual(
        readdirSync(releases).sort(),
        before,
        'no notes, no RELEASES.md',
      );
    } finally {
      rmSync(temp, {recursive: true, force: true});
    }
  });
});

describe('US-7.6 AC-3 (#141): the zip is the same bytes for the same files', () => {
  it('two zips of the same entries are equal (no clock in the zip)', async () => {
    const {buildZip} = await lib();
    const first = buildZip(entries());
    await new Promise((resolve) => setTimeout(resolve, 2100)); // past a DOS 2 s tick
    const second = buildZip(entries());
    assert.equal(sha(second), sha(first));
  });

  it('the zip holds the three files, in order, readable by unzip', async () => {
    const {buildZip} = await lib();
    const temp = mkdtempSync(join(tmpdir(), 'vc-us76-zip-'));
    try {
      const path = join(temp, 'x.zip');
      writeFileSync(path, buildZip(entries()));
      const list = spawnSync('unzip', ['-Z1', path], {encoding: 'utf8'});
      assert.equal(list.status, 0, list.stderr);
      assert.deepEqual(list.stdout.trim().split('\n'), [
        'main.js',
        'manifest.json',
        'styles.css',
      ]);
      const main = spawnSync('unzip', ['-p', path, 'main.js'], {
        encoding: 'utf8',
      });
      assert.equal(main.stdout, 'console.log("a");\n');
    } finally {
      rmSync(temp, {recursive: true, force: true});
    }
  });
});

describe('US-7.6 AC-3 and AC-4 (#141, #142): release.mjs does its steps in order', () => {
  // The code only: the header names the same steps in prose (amended at G4
  // #142, 2026-12-02: the markers were first matched inside comments).
  const release = (): string =>
    readFileSync(join(pluginDir, 'release.mjs'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
  const at = (text: string, marker: string): number => {
    const index = text.indexOf(marker);
    assert.ok(index >= 0, `release.mjs contains ${marker}`);
    return index;
  };

  it('the npm release script runs release.mjs', () => {
    const pkg = JSON.parse(
      readFileSync(join(pluginDir, 'package.json'), 'utf8'),
    );
    assert.equal(pkg.scripts.release, 'node release.mjs');
  });

  it('refusal, build, licence check, private-word check, then the zip (#142)', () => {
    const text = release();
    const order = [
      'releaseRefusal(',
      'npm run build',
      'checkLicences(',
      'check-private-words.sh',
      'buildZip(',
    ].map((marker) => at(text, marker));
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
  });

  it('the production bundle writes the metafile the licence check reads (#142)', () => {
    const config = readFileSync(join(pluginDir, 'esbuild.config.mjs'), 'utf8');
    assert.match(config, /metafile:\s*true/);
    assert.match(config, /main\.meta\.json/);
    assert.ok(
      existsSync(join(pluginDir, 'licences.mjs')),
      'plugin/licences.mjs exists',
    );
  });
});
