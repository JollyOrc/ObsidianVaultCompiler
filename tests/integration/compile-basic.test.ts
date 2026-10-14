import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryVaultCompiler } from '../../plugin/src/compiler.ts';

describe('basic vault compilation', () => {
  const files = {
    'index2compile.md': '# Index\n- ![[A.md]]\n- ![[B.md]]\n- ![[media.png]]\n',
    'A.md': '# A\nThis is the A section.\nSee [details](B.md) for more information.\n',
    'B.md': '# B\nHello from B.\nThis is additional B content.\n',
    'media.png': 'binary',
  };

  it('embeds all ToC entries in order', () => {
    const result = new InMemoryVaultCompiler(files).compile('index2compile.md');
    assert.match(result.content, /# A/);
    assert.match(result.content, /# B/);
    assert.ok(result.content.indexOf('# A') < result.content.indexOf('# B'));
  });

  it('copies referenced media once', () => {
    const result = new InMemoryVaultCompiler(files).compile('index2compile.md');
    assert.match(result.content, /assets\/media\.png/);
    assert.equal(result.stats.assetsCopied, 1);
  });

  it('converts in-text links to anchors', () => {
    const result = new InMemoryVaultCompiler(files).compile('index2compile.md');
    assert.match(result.content, /\[details\]\(#b\)/i);
  });
});
