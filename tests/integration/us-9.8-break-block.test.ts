/**
 * Tests for US-9.8 (#100 of Obsidian2Typst, story A): a note's `typst-break`
 * frontmatter key carried into the compiled note as an `o2t-break` block at
 * the top of the note's content. The block's reader is Obsidian2Typst US-051
 * (SCAR-040). Synthetic notes only (SCAR-035).
 *
 * Written before the code (G2, 2026-12-05): red until US-9.8 exists; the
 * guards are green today and must stay green.
 */

import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {InMemoryVaultCompiler} from '../../plugin/src/compiler.ts';
import type {CompileResult} from '../../plugin/src/compiler.ts';

type Files = Record<string, string>;

const FM = (key: string): string => `---\n${key}\n---\n`;
const BLOCK = (rule: string): string => `\`\`\`o2t-break\n${rule}\n\`\`\``;

function compile(
  files: Files,
  options: Record<string, unknown> = {},
  start = 'index.md',
): CompileResult {
  return new InMemoryVaultCompiler(files, {
    normaliseHeadings: true,
    ...options,
  }).compile(start);
}

/**
 * Every `o2t-break` block of the output, as full text. A quoted block keeps
 * its `> ` prefixes (US-9.8 AC-2: written where the content lands; the
 * reader warns there).
 */
function blocks(content: string): string[] {
  // Quote prefixes are stripped first: a quoted block is the same block
  // (US-9.8 AC-2: written where the content lands; the reader warns there).
  const unquoted = content.replace(/^> /gm, '');
  return [
    ...unquoted.matchAll(/^(`{3,}|~{3,})o2t-break\n([\s\S]*?)^\1$/gm),
  ].map((m) => `${m[1]}o2t-break\n${m[2]}${m[1]}`);
}

const messages = (r: CompileResult): string[] =>
  r.warningDetails.map((w) => w.message);

describe('US-9.8 AC-1 the key', () => {
  it('US-9.8 AC-1: page, right, left on an embedded note are carried (case ignored, trimmed)', () => {
    for (const [value, rule] of [
      ['page', 'page'],
      ['right', 'right'],
      [' LEFT ', 'left'],
      ['Right', 'right'],
    ] as const) {
      const r = compile({
        'index.md': '# Book\n\n![[Sect.md]]',
        'Sect.md': `${FM(`typst-break: ${value}`)}## Sect\n\nText.`,
      });
      assert.deepEqual(blocks(r.content), [BLOCK(rule)], r.content);
      assert.deepEqual(messages(r), []);
    }
  });

  it('US-9.8 AC-1: an invalid value warns at the note and is not carried', () => {
    const r = compile({
      'index.md': '# Book\n\n![[Sect.md]]',
      'Sect.md': `${FM('typst-break: spread')}## Sect\n\nText.`,
    });
    assert.deepEqual(blocks(r.content), [], r.content);
    assert.equal(messages(r).length, 1);
    assert.match(
      messages(r)[0]!,
      /The property typst-break of "Sect\.md" is "spread", not page, right or left; not carried/,
    );
  });

  it('US-9.8 AC-1: a non-text value warns with the text message', () => {
    const r = compile({
      'index.md': '# Book\n\n![[Sect.md]]',
      'Sect.md': `${FM('typst-break:\n  - right')}## Sect\n\nText.`,
    });
    assert.deepEqual(blocks(r.content), [], r.content);
    assert.ok(
      messages(r).some((m) => m.includes('Property typst-break must be text')),
      messages(r).join(' | '),
    );
  });
});

describe('US-9.8 AC-2 the block at the top of the note’s content', () => {
  it('US-9.8 AC-2: whole-note embed — the block is the first block of the note’s content, before its heading', () => {
    const r = compile({
      'index.md': '# Book\n\nIntro.\n\n![[Sect.md]]\n\nAfter.',
      'Sect.md': `${FM('typst-break: right')}## Sect\n\nText.`,
    });
    const lines = r.content.split('\n');
    const blockAt = lines.findIndex((l) => l === '```o2t-break');
    const headingAt = lines.findIndex((l) => l.startsWith('## Sect'));
    assert.ok(blockAt !== -1, r.content);
    assert.ok(headingAt !== -1, r.content);
    assert.ok(blockAt < headingAt, r.content);
    assert.deepEqual(blocks(r.content), [BLOCK('right')]);
  });

  it('US-9.8 AC-2: the starting note’s key — the block sits directly after the output frontmatter', () => {
    const r = compile({
      'index.md': `${FM('typst-preset: A5 print\ntypst-break: right')}# Book\n\nText.`,
    });
    assert.ok(
      r.content.startsWith(
        `---\ntypst-preset: A5 print\n---\n${BLOCK('right')}`,
      ),
      r.content,
    );
  });

  it('US-9.8 AC-2: the starting note without a preset — the block is the very first block', () => {
    const r = compile({
      'index.md': `${FM('typst-break: page')}# Book\n\nText.`,
    });
    assert.ok(r.content.startsWith(BLOCK('page')), r.content);
  });

  it('US-9.8 AC-2: a section embed carries the block before the section’s content', () => {
    const r = compile({
      'index.md': '# Book\n\n![[Sect.md#Part]]',
      'Sect.md': `${FM('typst-break: left')}# Sect\n\nIntro.\n\n## Part\n\nBody.`,
    });
    assert.deepEqual(blocks(r.content), [BLOCK('left')], r.content);
    assert.ok(
      r.content.indexOf(BLOCK('left')) < r.content.indexOf('Body.'),
      r.content,
    );
  });

  it('US-9.8 AC-2: a quoted embed carries the block where the content lands (the reader warns there)', () => {
    const r = compile({
      'index.md': '# Book\n\n> ![[Sect.md]]',
      'Sect.md': `${FM('typst-break: page')}## Sect\n\nText.`,
    });
    assert.deepEqual(blocks(r.content), [BLOCK('page')], r.content);
  });
});

describe('US-9.8 AC-3 repeats', () => {
  it('US-9.8 AC-3: a note embedded twice carries its block at both places', () => {
    const r = compile({
      'index.md': '# Book\n\n![[Sect.md]]\n\nMiddle.\n\n![[Sect.md]]',
      'Sect.md': `${FM('typst-break: right')}## Sect\n\nText.`,
    });
    assert.deepEqual(
      blocks(r.content),
      [BLOCK('right'), BLOCK('right')],
      r.content,
    );
  });
});

describe('US-9.8 AC-4, AC-5 the guards (green today)', () => {
  it('US-9.8 AC-4: a keyless compile is byte-identical to 0.27.1', () => {
    const files: Files = {
      'index.md': '# Book\n\nIntro.\n\n![[Sect.md]]',
      'Sect.md': '## Sect\n\nText.',
    };
    const r = compile(files);
    assert.equal(r.content, '# Book\nIntro.\n\n## Sect\nText.\n', r.content);
    assert.deepEqual(messages(r), []);
  });

  it('US-9.8 AC-5: the output frontmatter holds only typst-preset; no typst-break key in it', () => {
    const r = compile({
      'index.md': `${FM('typst-preset: A5 print')}# Book\n\nText.`,
    });
    assert.ok(
      r.content.startsWith('---\ntypst-preset: A5 print\n---\n'),
      r.content,
    );
    assert.ok(!r.content.includes('typst-break'), r.content);
  });
});
