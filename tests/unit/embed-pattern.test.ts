/**
 * Unit tests for the one image-embed pattern of a rendered map (US-4.2 AC-5,
 * US-4.9 AC-4) and the one regular-expression escape (#152, plugin review
 * WP-6). `main.ts` built the same pattern three times with its own escape;
 * `textmapper.ts` escaped inline (SCAR-017). Both now use `utils.ts`
 * (SCAR-031: the decision leaves the entry point, where no test reached it).
 */

import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {escapeRegExp, imageEmbedPattern} from '../../plugin/src/utils.ts';

/** A plugin source file, read relative to this test (any working folder). */
const source = (name: string): string =>
  readFileSync(new URL(`../../plugin/src/${name}`, import.meta.url), 'utf8');

describe('#152 escapeRegExp', () => {
  it('escapes every character with a meaning in a pattern', () => {
    const special = '.*+?^${}()|[]\\';
    assert.ok(new RegExp('^' + escapeRegExp(special) + '$').test(special));
  });

  it('leaves letters, digits, slashes and spaces alone', () => {
    assert.equal(escapeRegExp('maps/Map 1.svg'), 'maps/Map 1\\.svg');
  });
});

describe('#152 imageEmbedPattern', () => {
  const ref = 'assets/map (1).svg';

  it('matches the embed of the reference and captures its alt text', () => {
    const match = `before ![The Fen](${ref}) after`.match(
      imageEmbedPattern(ref),
    );
    assert.equal(match?.[0], `![The Fen](${ref})`);
    assert.equal(match?.[1], 'The Fen');
  });

  it('matches an empty alt text', () => {
    assert.equal(`![](${ref})`.match(imageEmbedPattern(ref))?.[1], '');
  });

  it('takes the reference literally: a dot is not any character', () => {
    assert.equal(imageEmbedPattern('a.svg').test('![x](aXsvg)'), false);
  });

  it('does not match another reference, a longer one or a plain link', () => {
    const pattern = imageEmbedPattern(ref);
    assert.equal(pattern.test('![x](assets/map (2).svg)'), false);
    assert.equal(pattern.test(`![x](${ref}.bak)`), false);
    assert.equal(pattern.test(`[x](${ref})`), false);
  });

  it('with the global flag, a replace reaches every embed of the reference', () => {
    const text = `![a](${ref}) and ![b](${ref}) and ![c](other.svg)`;
    assert.equal(
      text.replace(imageEmbedPattern(ref, 'g'), 'X'),
      'X and X and ![c](other.svg)',
    );
  });
});

describe('#152 one pattern, one escape (SCAR-017, SCAR-031)', () => {
  const main = source('main.ts');
  const textmapper = source('textmapper.ts');

  it('main.ts builds no embed pattern and has no escape of its own', () => {
    assert.equal(main.match(/new RegExp\(/g), null);
    assert.equal(main.includes('escapeRegExp('), false);
    assert.equal((main.match(/imageEmbedPattern\(/g) ?? []).length, 3);
  });

  it('textmapper.ts uses the shared escape', () => {
    assert.equal(textmapper.includes('[.*+?^${}()|[\\]\\\\]'), false);
    assert.ok(textmapper.includes('escapeRegExp('));
  });
});

describe('#152 D3: no outputFile migration when settings load', () => {
  it('loadSettings takes the stored settings as they are', () => {
    const main = source('main.ts');
    const body = main.slice(
      main.indexOf('async loadSettings()'),
      main.indexOf('async saveSettings()'),
    );
    assert.ok(body.length > 0);
    assert.equal(body.includes('outputFile'), false);
  });
});
