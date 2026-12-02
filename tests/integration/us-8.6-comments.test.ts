/**
 * US-8.6 AC-2, AC-3, AC-5, AC-6 (#148; G2, 2026-12-02): every HTML comment the
 * compiler writes stays one comment, whatever a renderer's message or a note's
 * name holds. AC-6's second half (a book without such texts is byte-identical
 * to 0.27.1) is the existing golden tests (`us-7.4-golden`, `fixture-vault`)
 * staying green. Red until #149, except the guards named below.
 */

import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {InMemoryVaultCompiler} from '../../plugin/src/compiler.ts';
import type {
  CompileResult,
  TextMapperRenderer,
} from '../../plugin/src/compiler.ts';

/** A renderer whose every map fails with `message`. */
class FailingRenderer implements TextMapperRenderer {
  constructor(private readonly message: string) {}
  isAvailable(): boolean {
    return true;
  }
  async render(): Promise<void> {
    throw new Error(this.message);
  }
}

const MAP = '```text-mapper\n0101 forest "The Forest"\n```\n';

/** A book with every case of AC-2 and AC-3. */
const book = (): Promise<CompileResult> =>
  new InMemoryVaultCompiler(
    {
      'index.md': [
        '# Book',
        '',
        MAP,
        '![[Part 1--Intro]]',
        '',
        '![[Fen--Hare]]',
        '',
        '![[Fen--Hare]]',
        '',
        '![[Bin--Data]]',
        '',
      ].join('\n'),
      'Part 1--Intro.md': '# Intro\nIntro text.\n![[Part 1--Intro]]\n',
      'Fen--Hare.md': '---\nmight: 3\n---\nFen hares are shy.\n',
      'Bin--Data.md': 'valid start\x00\x01 binary',
    },
    {
      renderer: new FailingRenderer('bad --> input'),
      entryMarkerKeys: ['might'],
      normaliseHeadings: true,
    },
  ).compileAsync('index.md');

describe('US-8.6 AC-2: the renderer message', () => {
  it('becomes `bad - -> input`, the comment is the whole line', async () => {
    const r = await book();
    assert.match(
      r.content,
      /^<!-- Warning: TextMapper placeholder — bad - -> input -->$/m,
    );
  });
});

describe('US-8.6 AC-3: note names', () => {
  it('circular: `Part 1- -Intro.md`', async () => {
    const r = await book();
    assert.ok(
      r.content.includes(
        '<!-- Circular dependency avoided: Part 1- -Intro.md -->',
      ),
      r.content,
    );
  });

  it('repeat: `Fen- -Hare` (guard: already so in 0.27.1, by hand)', async () => {
    const r = await book();
    assert.ok(
      r.content.includes('<!-- repeat of "Fen- -Hare" omitted -->'),
      r.content,
    );
  });

  it('unreadable: `Bin- -Data.md`', async () => {
    const r = await book();
    assert.ok(
      r.content.includes('<!-- Warning: Unreadable file: Bin- -Data.md -->'),
      r.content,
    );
  });
});

describe('US-8.6 AC-5: one comment each', () => {
  it('every `<!--` has its own `-->`, nothing is left between comments', async () => {
    const r = await book();
    const opens = r.content.split('<!--').length - 1;
    const closes = r.content.split('-->').length - 1;
    // Guard (SCAR-023): the book really holds the four cases.
    assert.ok(opens >= 4, `comments: ${opens}`);
    assert.equal(closes, opens, r.content);
    const outside = r.content.replace(/<!--[\s\S]*?-->/g, '');
    assert.doesNotMatch(outside, /-->|- ->|input/, outside);
  });
});

describe('US-8.6 AC-6: elsewhere as written (guards: already so in 0.27.1)', () => {
  it('the warning list keeps the message and the names as they are', async () => {
    const r = await book();
    assert.ok(
      r.warnings.includes('Warning: TextMapper render failed: bad --> input'),
      r.warnings.join('\n'),
    );
    assert.ok(
      r.warnings.includes('Warning: Unreadable file: Bin--Data.md'),
      r.warnings.join('\n'),
    );
  });
});
