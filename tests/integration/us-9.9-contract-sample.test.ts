/**
 * US-9.9 AC-8 (G2, 2026-12-08): the shared contract sample for Obsidian2Typst
 * (`tests/fixtures/contract/vc-o2t-sample.md`, US-9.7) gains a note with
 * `typst-keep: true` and its `o2t-keep` block. The sample is not edited at G2;
 * this test is the red expectation, and the code step changes the sample.
 *
 * Planned API (not imported here): `plugin/src/keep-block.ts`, `keepBlock()`.
 *
 * Planned sample change (with the code, in both repos, hash check): a new note
 * `Skill Card.md` (`typst-keep: true`, `# Skill Card`, one text line) embedded
 * from `index.md` under a new `## Skills` heading after `## Notes`; in the
 * sample the block ends up between `## Skills` and `### Skill Card`:
 *   ## Skills
 *   ```o2t-keep
 *   ```
 *
 *   ### Skill Card
 *   Practice makes a steady hand.
 * and `us-9.7-contract-sample.test.ts` counts one `o2t-keep` block as well.
 *
 * Red until US-9.9 is implemented (G2, 2026-12-08).
 */

import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const SAMPLE = new URL(
  '../fixtures/contract/vc-o2t-sample.md',
  import.meta.url,
);

describe('US-9.9 AC-8: the contract sample carries an o2t-keep block', () => {
  it('US-9.9 AC-8: the sample holds exactly one empty o2t-keep block, followed by a heading', () => {
    const text = readFileSync(SAMPLE, 'utf8');
    assert.equal(text.match(/^```o2t-keep$/gm)?.length ?? 0, 1, text);
    assert.match(text, /^```o2t-keep\n```\n\n#{1,6} \S/m, text);
  });

  it('US-9.9 AC-8: the sample keeps its other blocks (guard)', () => {
    const text = readFileSync(SAMPLE, 'utf8');
    for (const lang of [
      'o2t-entry',
      'o2t-details',
      'o2t-encounter',
      'o2t-break',
    ]) {
      assert.equal(
        text.match(new RegExp('^```' + lang + '$', 'gm'))?.length ?? 0,
        1,
        lang,
      );
    }
  });
});
