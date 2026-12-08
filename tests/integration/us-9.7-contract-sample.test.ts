/**
 * US-9.7 AC-1, AC-2 (#151; G2, 2026-12-02): the contract sample for Obsidian2Typst.
 * `tests/fixtures/contract/vc-o2t-sample.md` is the compiled book of the
 * notes below, byte for byte. Obsidian2Typst keeps an identical copy (AC-3,
 * compared by the control project). Change the file only on purpose: a
 * change here is a change to the contract.
 */

import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {InMemoryVaultCompiler} from '../../plugin/src/compiler.ts';
import type {CompileResult} from '../../plugin/src/compiler.ts';

/** The synthetic notes of AC-1. */
const NOTES: Record<string, string> = {
  'index.md': [
    '# Sample book',
    '',
    '## Creatures',
    '',
    '![[Fen Hare]]',
    '',
    '## Crafts',
    '',
    '![[Reed Weaving]]',
    '',
    '## Places',
    '',
    '![[Mire Hollow]]',
    '',
    '## Notes',
    '',
    '![[Field Notes]]',
    '',
    // US-9.9 (T-9.9-C, 2026-12-08): a kept section.
    '## Skills',
    '',
    '![[Skill Card]]',
    '',
  ].join('\n'),
  'Fen Hare.md': [
    '---',
    'vigour: 11',
    'might: 4',
    'wits: 2',
    'speed: 5',
    'attacks:',
    '  - "Kick: 2d6"',
    '  - "**Bite**: 1d6"',
    'skills:',
    '  - Quick Step',
    'tags:',
    '  - beast',
    '---',
    'Fen hares are shy and fast, and they flee from anything larger than a fox.',
    '',
  ].join('\n'),
  'Reed Weaving.md': [
    '---',
    'pace: Brisk',
    'kind: craft',
    '---',
    'You weave reeds into mats and baskets.',
    '',
  ].join('\n'),
  'Mire Hollow.md': [
    '# Mire Hollow',
    '',
    'A wet hollow between the reeds.',
    '',
    '> [!encounter] Night watch',
    '> - 2 × [[Fen Hare]]',
    '> - 1 × Lost Pilgrim',
    '',
  ].join('\n'),
  // US-9.8 (T-9.8-C, 2026-12-05): the sample carries one `o2t-break` block.
  'Field Notes.md': [
    '---',
    'typst-break: right',
    '---',
    '# Field Notes',
    '',
    'Notes taken in the field.',
    '',
  ].join('\n'),
  // US-9.9 (T-9.9-C, 2026-12-08): the sample carries one `o2t-keep` block.
  'Skill Card.md': [
    '---',
    'typst-keep: true',
    '---',
    '# Skill Card',
    '',
    'Practice makes a steady hand.',
    '',
  ].join('\n'),
};

const compile = (): CompileResult =>
  new InMemoryVaultCompiler(NOTES, {
    entryMarkerKeys: ['vigour'],
    detailMarkerKeys: ['pace', 'kind'],
    encounterCalloutType: 'encounter',
    normaliseHeadings: true,
  }).compile('index.md');

const SAMPLE = new URL(
  '../fixtures/contract/vc-o2t-sample.md',
  import.meta.url,
);

const count = (text: string, language: string): number =>
  text.match(new RegExp('^`{3,}' + language + '$', 'gm'))?.length ?? 0;

describe('US-9.7: the contract sample for Obsidian2Typst', () => {
  it('AC-1: one block of each kind, no warnings', () => {
    const r = compile();
    assert.deepEqual(
      // US-9.8 (T-9.8-C, 2026-12-05): the sample also holds one `o2t-break`;
      // US-9.9 (T-9.9-C, 2026-12-08): and one `o2t-keep`.
      [
        'o2t-entry',
        'o2t-details',
        'o2t-encounter',
        'o2t-break',
        'o2t-keep',
      ].map((l) => count(r.content, l)),
      [1, 1, 1, 1, 1],
      r.content,
    );
    assert.deepEqual(r.warnings, []);
  });

  it('AC-2: the compiled book equals the sample, byte for byte', () => {
    assert.equal(compile().content, readFileSync(SAMPLE, 'utf8'));
  });
});
