/**
 * Unit tests for US-9.9: a note's `typst-keep` key read from its frontmatter
 * and the `o2t-keep` block written for it (reader: Obsidian2Typst US-053,
 * SCAR-040).
 *
 * Planned API, new module `plugin/src/keep-block.ts`:
 *   export const KEEP_BLOCK_LANG = 'o2t-keep';
 *   export function keepBlock(): string;  // "```o2t-keep\n```"
 *   export function readKeepKey(
 *     yaml: string | null, noteName: string,
 *   ): {keep?: true; warning?: string};
 *
 * Red until US-9.9 is implemented (G2, 2026-12-08). This file imports the
 * planned module, so it fails as a whole until the module exists; the
 * integration files do not import it.
 */

import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {
  KEEP_BLOCK_LANG,
  keepBlock,
  readKeepKey,
} from '../../plugin/src/keep-block.ts';

const WARNING = (note: string): string =>
  `The property typst-keep of "${note}" must be true or false; not carried`;

describe('US-9.9 AC-2 the block', () => {
  it('US-9.9 AC-2: keepBlock is a fenced o2t-keep block with an empty body', () => {
    assert.equal(KEEP_BLOCK_LANG, 'o2t-keep');
    assert.equal(keepBlock(), '```o2t-keep\n```');
  });
});

describe('US-9.9 AC-1 the key, value table', () => {
  for (const value of ['true', 'True', 'TRUE']) {
    it(`US-9.9 AC-1: ${value} (YAML boolean) is carried`, () => {
      assert.deepEqual(readKeepKey(`typst-keep: ${value}`, 'Sample Skill'), {
        keep: true,
      });
    });
  }

  for (const [label, yaml] of [
    ['false', 'typst-keep: false'],
    ['False', 'typst-keep: False'],
    ['null', 'typst-keep: null'],
    ['empty', 'typst-keep:'],
    ['tilde', 'typst-keep: ~'],
    ['absent', 'other: 1'],
    ['no frontmatter', null],
    ['empty frontmatter', ''],
  ] as const) {
    it(`US-9.9 AC-1: ${label} gives nothing, no warning`, () => {
      assert.deepEqual(readKeepKey(yaml, 'Sample Skill'), {});
    });
  }

  for (const [label, yaml] of [
    ['"true" quoted', 'typst-keep: "true"'],
    ['yes', 'typst-keep: yes'],
    ['1', 'typst-keep: 1'],
    ['[true]', 'typst-keep: [true]'],
    ['a list', 'typst-keep:\n  - true'],
    ['a mapping', 'typst-keep:\n  a: true'],
    ['other text', 'typst-keep: maybe'],
  ] as const) {
    it(`US-9.9 AC-1: ${label} warns and is not carried`, () => {
      assert.deepEqual(readKeepKey(yaml, 'Sample Skill'), {
        warning: WARNING('Sample Skill'),
      });
    });
  }

  it('US-9.9 AC-1: the note name is filled into the warning', () => {
    assert.equal(
      readKeepKey('typst-keep: yes', 'Reed Weaving').warning,
      WARNING('Reed Weaving'),
    );
  });

  it('US-9.9 AC-1: YAML that does not parse gives nothing', () => {
    assert.deepEqual(
      readKeepKey('typst-keep: [true\n  : :', 'Sample Skill'),
      {},
    );
  });

  it('US-9.9 AC-1: YAML that is not a mapping gives nothing', () => {
    assert.deepEqual(readKeepKey('- typst-keep: true', 'Sample Skill'), {});
  });

  it('US-9.9 AC-1: the key is read independently of typst-break', () => {
    assert.deepEqual(
      readKeepKey('typst-break: spread\ntypst-keep: true', 'Sample Skill'),
      {keep: true},
    );
  });
});
