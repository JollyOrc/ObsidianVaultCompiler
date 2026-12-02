/**
 * US-8.6 AC-1, AC-4 (#148; G2, 2026-12-02): outside text cannot break out of
 * an HTML comment. Name chosen at G2: `commentText(text)`, exported from
 * `plugin/src/utils.ts` (the one function, rule 6). Reached through a dynamic
 * import so that the type check stays green before the code exists
 * (SCAR-044). Red until #149.
 */

import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(
  new URL('../../plugin/package.json', import.meta.url),
);
const ts = require('typescript') as typeof import('typescript');

const commentText = async (text: string): Promise<string> => {
  const utils: Record<string, unknown> =
    await import('../../plugin/src/utils.ts');
  assert.equal(
    typeof utils.commentText,
    'function',
    'utils exports commentText',
  );
  return (utils.commentText as (text: string) => string)(text);
};

describe('US-8.6 AC-1: the one function', () => {
  const rows: [string, string, string][] = [
    ['an arrow', 'bad --> input', 'bad - -> input'],
    ['the other closing form', 'x --!> y', 'x - -!> y'],
    ['three hyphens', 'a---b', 'a- - -b'],
    ['four hyphens', 'a----b', 'a- - - -b'],
    ['a line break', 'two\nlines', 'two lines'],
    ['a Windows line break', 'two\r\nlines', 'two lines'],
    ['an old Mac line break', 'two\rlines', 'two lines'],
    ['a plain name', 'Fen Hare', 'Fen Hare'],
    ['one hyphen', 'well-known', 'well-known'],
    ['empty text', '', ''],
  ];
  for (const [name, text, expected] of rows) {
    it(`${name}: ${JSON.stringify(text)} → ${JSON.stringify(expected)}`, async () => {
      assert.equal(await commentText(text), expected);
    });
  }

  it('no result holds "--", whatever the run of hyphens', async () => {
    for (let n = 2; n <= 9; n++) {
      const out = await commentText(`a${'-'.repeat(n)}>b`);
      assert.doesNotMatch(out, /--/, `${n} hyphens`);
    }
  });
});

describe('US-8.6 AC-4: every comment with outside text goes through it', () => {
  /** The compiler's own markers, removed before output (SCAR-039). */
  const INTERNAL = /__v(?:entry|encounter|s|e|l)__/;

  /**
   * Each `${…}` between `<!--` and `-->` inside one template literal of the
   * plugin's sources, read with the TypeScript parser (as
   * `us-7.4-string-table.test.ts`), so strings, regular expressions and
   * comments never pair a `<!--` with a far `-->` (SCAR-023).
   */
  const insertions = (): {file: string; expression: string}[] => {
    const dir = new URL('../../plugin/src/', import.meta.url);
    const found: {file: string; expression: string}[] = [];
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
      const source = ts.createSourceFile(
        file,
        readFileSync(new URL(file, dir), 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      );
      const visit = (node: import('typescript').Node): void => {
        if (ts.isTemplateExpression(node)) {
          // The template as text, each insertion as a numbered mark.
          const text =
            node.head.text +
            node.templateSpans
              .map((s, i) => `\u0000${i}\u0000` + s.literal.text)
              .join('');
          for (const comment of text.matchAll(/<!--((?:(?!-->)[\s\S])*)-->/g)) {
            if (INTERNAL.test(comment[1])) continue;
            for (const mark of comment[1].matchAll(/\u0000(\d+)\u0000/g)) {
              const span = node.templateSpans[Number(mark[1])];
              found.push({file, expression: span.expression.getText(source)});
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    return found;
  };

  it('every insertion is commentText(…)', () => {
    const found = insertions();
    // Guard (SCAR-023): the check really reaches the comments it is about.
    // 0.27.1: 12 insertions (7 of outside text, 5 of fixed messages).
    assert.ok(found.length >= 12, `insertions found: ${found.length}`);
    const offenders = found.filter((f) => !/^commentText\(/.test(f.expression));
    assert.deepEqual(offenders, []);
  });
});
