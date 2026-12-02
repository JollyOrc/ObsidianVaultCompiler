/**
 * US-7.6 AC-4 (G2, 2026-12-02): the licence check of what the bundle really
 * holds (SCAR-036). Names chosen at G2, after Game Card Creator's
 * `build/licences.mjs` (copied with its origin, SCAR-001): `plugin/licences.mjs`
 * exports `ALLOWED_LICENCES`, `packageDirs(metafile)`,
 * `bundledPackages(metafile)`, `licenceReport(names, read)` and
 * `checkLicences(report)`. `release.mjs` prefixes each problem line with
 * `release: `. Red until #142.
 */

import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

type Report = {name: string; version: string; licence: string}[];
const lib = (): Promise<{
  ALLOWED_LICENCES: string[];
  packageDirs: (metafile: {
    inputs?: Record<string, unknown>;
  }) => Map<string, string>;
  bundledPackages: (metafile: {inputs?: Record<string, unknown>}) => string[];
  licenceReport: (
    names: string[],
    read: (name: string) => {version?: string; license?: unknown} | null,
  ) => Report;
  checkLicences: (report: Report) => string[];
}> =>
  import(
    join(
      fileURLToPath(new URL('../../plugin/', import.meta.url)),
      'licences.mjs',
    )
  );

const metafile = {
  inputs: {
    'src/main.ts': {},
    'node_modules/yaml/dist/index.js': {},
    'node_modules/yaml/dist/compose/composer.js': {},
    'node_modules/@scope/pkg/lib/a.js': {},
    'node_modules/outer/node_modules/inner/index.js': {},
  },
};

describe('US-7.6 AC-4 (#142): the packages come from the bundle, not package.json', () => {
  it('each package once, sorted; scoped names whole; nested packages by their own folder', async () => {
    const {bundledPackages, packageDirs} = await lib();
    assert.deepEqual(bundledPackages(metafile), [
      '@scope/pkg',
      'inner',
      'yaml',
    ]);
    assert.equal(
      packageDirs(metafile).get('inner'),
      'node_modules/outer/node_modules/inner',
    );
  });

  it('a bundle of our own sources only holds no package', async () => {
    const {bundledPackages} = await lib();
    assert.deepEqual(bundledPackages({inputs: {'src/main.ts': {}}}), []);
  });
});

describe('US-7.6 AC-4 (#142): the allowed list decides', () => {
  const report = (licence: string): Report => [
    {name: 'p', version: '1.0.0', licence},
  ];

  it("the allowed list is the owner's (Q2, 2026-12-02)", async () => {
    const {ALLOWED_LICENCES} = await lib();
    assert.deepEqual([...ALLOWED_LICENCES].sort(), [
      '0BSD',
      'Apache-2.0',
      'BSD-2-Clause',
      'BSD-3-Clause',
      'ISC',
      'MIT',
    ]);
  });

  it("today's bundle passes: yaml 2.9.1, ISC", async () => {
    const {checkLicences} = await lib();
    assert.deepEqual(
      checkLicences([{name: 'yaml', version: '2.9.1', licence: 'ISC'}]),
      [],
    );
  });

  it('a licence not on the list: one line naming package, version and licence', async () => {
    const {checkLicences} = await lib();
    assert.deepEqual(checkLicences(report('GPL-3.0')), [
      'p 1.0.0 has the licence GPL-3.0, not on the allowed list',
    ]);
  });

  it('no licence: one line', async () => {
    const {checkLicences} = await lib();
    assert.deepEqual(checkLicences(report('')), ['p 1.0.0 has no licence']);
  });

  it('SPDX OR needs one allowed, AND needs all', async () => {
    const {checkLicences} = await lib();
    assert.deepEqual(checkLicences(report('MIT OR GPL-3.0')), []);
    assert.deepEqual(checkLicences(report('(MIT OR Apache-2.0)')), []);
    assert.equal(checkLicences(report('MIT AND GPL-3.0')).length, 1);
  });

  it('one line per failing package, the passing ones silent', async () => {
    const {checkLicences} = await lib();
    const lines = checkLicences([
      {name: 'a', version: '1.0.0', licence: 'MIT'},
      {name: 'b', version: '2.0.0', licence: 'AGPL-3.0'},
      {name: 'c', version: '3.0.0', licence: ''},
    ]);
    assert.equal(lines.length, 2);
    assert.match(lines[0], /^b 2\.0\.0 /);
    assert.match(lines[1], /^c 3\.0\.0 /);
  });
});

describe("US-7.6 AC-4 (#142): the report reads each package's own package.json", () => {
  it('version and licence per name; a missing or odd licence becomes empty', async () => {
    const {licenceReport} = await lib();
    const read = (name: string) =>
      ({
        yaml: {version: '2.9.1', license: 'ISC'},
        old: {version: '0.1.0', license: {type: 'MIT'}},
      })[name] ?? null;
    assert.deepEqual(licenceReport(['yaml', 'old', 'gone'], read), [
      {name: 'yaml', version: '2.9.1', licence: 'ISC'},
      {name: 'old', version: '0.1.0', licence: ''},
      {name: 'gone', version: '', licence: ''},
    ]);
  });
});
