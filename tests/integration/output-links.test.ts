import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryVaultCompiler } from '../../plugin/src/compiler.ts';

describe('compiled output link portability', () => {
  const files = {
    'index2compile.md': '# Index\n- ![[A.md]]\n- ![[B.md]]\n- [external](https://example.com/path)\n- [mail](mailto:test@example.com)\n',
    'A.md': '# A\nSee [B](B.md) and ![](media.png).\n',
    'B.md': '# B\nHello from B.\n',
    'media.png': 'binary',
  };

  it('only contains portable link targets', () => {
    const result = new InMemoryVaultCompiler(files).compile('index2compile.md');
    const links = [...result.content.matchAll(/(?<!\!)\[[^\]]*\]\(([^)]+)\)/g)];
    for (const match of links) {
      const target = match[1];
      const portable =
        target.startsWith('#') ||
        target.startsWith('assets/') ||
        target.startsWith('http://') ||
        target.startsWith('https://') ||
        target.startsWith('mailto:');
      assert.ok(portable, `non-portable link target: ${target}`);
    }
  });

  it('records warnings with source details', () => {
    const filesWithMissing = {
      'index2compile.md': '# Index\n- ![[missing.md]]\n',
    };
    const result = new InMemoryVaultCompiler(filesWithMissing).compile('index2compile.md');
    assert.ok(result.warningDetails.length > 0);
    assert.equal(result.warningDetails[0].file, 'index2compile.md');
    assert.ok(typeof result.warningDetails[0].line === 'number');
    assert.ok(result.warningDetails[0].link.includes('missing.md'));
  });
});