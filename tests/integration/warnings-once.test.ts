/**
 * Tests for "each problem is reported once, where it was written" (US-8.5,
 * from #88, decided 2026-10-31).
 *
 * Expected values come from the story's examples, which were measured with
 * v0.17.0 for the "today" column; the AC-5 hashes are the compiled text of the
 * fixture vault before the change. Tests that need the code are `todo` until
 * the code step.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { InMemoryVaultCompiler } from '../../plugin/src/compiler.ts';
import type { CompileResult } from '../../plugin/src/compiler.ts';

const TODO = 'US-8.5: code not written yet (#93)';

/** US-8.5 | Compiles `files` from `index.md`. */
function compile(files: Record<string, string>, normaliseHeadings = false): CompileResult {
  return new InMemoryVaultCompiler(files, { enableTextMapper: true, assetFolder: 'assets', normaliseHeadings }).compile('index.md');
}

const DUP = { 'a/dup.md': '# A\n\nfrom a\n', 'b/dup.md': '# B\n\nfrom b\n' };
const AMBIGUOUS = 'Ambiguous filename dup.md; using a/dup.md';

describe('US-8.5 AC-1, AC-2: one problem, one entry', () => {
  it('A: a map block gives no warning at all', { todo: TODO }, () => {
    const r = compile({ 'index.md': '# Index\n\n```text-mapper\n0101 grass "Vale"\n```\n' });
    assert.deepEqual(r.warnings, []);
    assert.deepEqual(r.warningDetails, []);
    assert.equal(r.stats.missingReferences, 0);
  });

  it('B: a missing embed is reported once', { todo: TODO }, () => {
    const r = compile({ 'index.md': '# Index\n\n![[Gone]]\n' });
    assert.deepEqual(r.warnings, ['Warning: Missing include']);
    assert.deepEqual(r.warningDetails, [{ message: 'Missing include', link: 'Gone', file: 'index.md', line: 3 }]);
    assert.equal(r.stats.missingReferences, 1);
  });

  it('C: a missing wiki link is reported once, as a wiki link', { todo: TODO }, () => {
    const r = compile({ 'index.md': '# Index\n\nSee [[Gone]] here.\n' });
    assert.deepEqual(r.warnings, ['Warning: Missing wiki link']);
    assert.deepEqual(r.warningDetails, [{ message: 'Missing wiki link', link: 'Gone', file: 'index.md', line: 3 }]);
    assert.equal(r.stats.missingReferences, 1);
  });

  it('F: a missing image is reported once, as an asset', { todo: TODO }, () => {
    const r = compile({ 'index.md': '# Index\n\n![](gone.png)\n' });
    assert.deepEqual(r.warnings, ['Warning: Missing asset']);
    assert.deepEqual(r.warningDetails, [{ message: 'Missing asset', link: 'gone.png', file: 'index.md', line: 3 }]);
    assert.equal(r.stats.missingReferences, 1);
  });

  it('a link that is found gives nothing', () => {
    const r = compile({ 'index.md': '# Index\n\n![[Here]]\n\nSee [[Here]].\n', 'Here.md': '# Here\n\nText.\n' });
    assert.deepEqual(r.warnings, []);
    assert.deepEqual(r.warningDetails, []);
  });

  it('the lookup itself never warns or counts (text check over resolve)', { todo: TODO }, () => {
    const src = readFileSync(new URL('../../plugin/src/compiler.ts', import.meta.url), 'utf8');
    const body = src.match(/\n {2}private resolve\([^)]*\)[^{]*\{([\s\S]*?)\n {2}\}\n/);
    assert.ok(body, 'resolve exists');
    assert.doesNotMatch(body[1], /this\.warnings\.push|this\.warningDetails\.push|missingReferences/);
  });
});

describe('US-8.5 AC-3: ambiguous names are reported per link', () => {
  it('E: an embed and a wiki link each report, with their lines', { todo: TODO }, () => {
    const r = compile({ 'index.md': '# Index\n\n![[dup]]\n\nSee [[dup]].\n', ...DUP });
    assert.deepEqual(r.warnings, [`Warning: ${AMBIGUOUS}`, `Warning: ${AMBIGUOUS}`]);
    assert.deepEqual(r.warningDetails, [
      { message: AMBIGUOUS, link: 'dup', file: 'index.md', line: 3 },
      { message: AMBIGUOUS, link: 'dup', file: 'index.md', line: 5 },
    ]);
    assert.match(r.content, /from a/);
    assert.doesNotMatch(r.content, /from b/);
  });

  for (const normaliseHeadings of [true, false]) {
    it(`E2: a wrapper around an ambiguous embed reports once ("Normalise headings" ${normaliseHeadings ? 'on: pass-through' : 'off'})`, { todo: TODO }, () => {
      const r = compile({ 'index.md': '# Index\n\n- [[Wrapper]]\n', 'Wrapper.md': '![[dup]]\n', ...DUP }, normaliseHeadings);
      assert.deepEqual(r.warningDetails, [{ message: AMBIGUOUS, link: 'dup', file: 'Wrapper.md', line: 1 }]);
      assert.deepEqual(r.warnings, [`Warning: ${AMBIGUOUS}`]);
    });
  }

  it('E3: an ambiguous image reports once and keeps the first path', { todo: TODO }, () => {
    const r = compile({ 'index.md': '# Index\n\n![](logo.png)\n', 'x/logo.png': '', 'y/logo.png': '' });
    const message = 'Ambiguous filename logo.png; using x/logo.png';
    assert.deepEqual(r.warningDetails, [{ message, link: 'logo.png', file: 'index.md', line: 3 }]);
    assert.deepEqual(r.warnings, [`Warning: ${message}`]);
    assert.match(r.content, /!\[\]\(assets\/logo\.png\)/);
  });
});

describe('US-8.5 AC-4: composed cases', () => {
  it('a ToC item reports once, from the embed it becomes', { todo: TODO }, () => {
    const r = compile({ 'index.md': '# Index\n\n- [[dup]]\n', ...DUP });
    assert.equal(r.warningDetails.length, 1);
    assert.equal(r.warningDetails[0].message, AMBIGUOUS);
    assert.equal(r.warnings.length, 1);
  });

  it('a note embedded twice reports its problem twice, once per place (as today)', { todo: TODO }, () => {
    const r = compile({ 'index.md': '# Index\n\n![[Part]]\n\n![[Part]]\n', 'Part.md': '# Part\n\n![[Gone]]\n' });
    const detail = { message: 'Missing include', link: 'Gone', file: 'Part.md', line: 3 };
    assert.deepEqual(r.warningDetails, [detail, detail]);
    assert.deepEqual(r.warnings, ['Warning: Missing include', 'Warning: Missing include']);
    assert.equal(r.stats.missingReferences, 2);
  });
});

const VAULT_DIR = resolve(new URL('../../', import.meta.url).pathname, 'tests/fixtures/basic-vault');

/** US-8.5 | The fixture vault as Obsidian sees it (dot folders skipped). */
function loadVault(dir: string, files: Record<string, string> = {}): Record<string, string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) loadVault(path, files);
    else files[relative(VAULT_DIR, path)] = entry.name.endsWith('.md') ? readFileSync(path, 'utf8') : '';
  }
  return files;
}

/** US-8.5 | Compiles a fixture start note. */
function compileFixture(start: string, normaliseHeadings: boolean): CompileResult {
  return new InMemoryVaultCompiler(loadVault(VAULT_DIR), { enableTextMapper: true, assetFolder: 'assets', normaliseHeadings }).compile(start);
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);

describe('US-8.5 AC-5: the compiled text does not change', () => {
  // Measured 2026-10-31 with v0.17.0, before the change.
  const BEFORE: Array<[string, boolean, string]> = [
    ['index2compile.md', false, '078bc3fff078bc19'],
    ['index2compile.md', true, 'ed3b10982dcd3570'],
    ['Smoke/Smoke book.md', false, '9ad1f566a7dc74d0'],
    ['Smoke/Smoke book.md', true, 'e6c94dc2f6fd2957'],
  ];
  for (const [start, normaliseHeadings, hash] of BEFORE) {
    it(`${start}, "Normalise headings" ${normaliseHeadings ? 'on' : 'off'}: byte-identical`, () => {
      assert.equal(sha(compileFixture(start, normaliseHeadings).content), hash);
    });
  }

  it('fixture warnings: index2compile.md has only its real missing note; the smoke book none', { todo: TODO }, () => {
    const index = compileFixture('index2compile.md', false);
    assert.deepEqual(index.warnings, ['Warning: Missing include']);
    assert.deepEqual(index.warningDetails, [{ message: 'Missing include', link: 'missing.md', file: 'index2compile.md', line: 6 }]);
    const smoke = compileFixture('Smoke/Smoke book.md', false);
    assert.deepEqual(smoke.warnings, []);
    assert.deepEqual(smoke.warningDetails, []);
  });
});
