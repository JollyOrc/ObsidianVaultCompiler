/**
 * Tests for US-9.9 (Obsidian2Typst issue #100, story B follow-up): a note's
 * `typst-keep` frontmatter key carried into the compiled note as an
 * `o2t-keep` block at the top of the note's content, before the injected
 * heading. The block's reader is Obsidian2Typst US-053 (SCAR-040).
 * Synthetic notes only (SCAR-035).
 *
 * Planned API (new module `plugin/src/keep-block.ts`, used by compiler.ts;
 * these tests drive only the compiler): `readKeepKey(yaml, noteName):
 * {keep?: true; warning?: string}`, `keepBlock(): string` ("```o2t-keep\n```"),
 * `KEEP_BLOCK_LANG = 'o2t-keep'`.
 *
 * Red until US-9.9 is implemented (G2, 2026-12-08); the AC-6 and AC-7 guards
 * are green today and must stay green.
 *
 * G2 findings: heading injection is off only for the starting note (and for
 * section embeds, whose section starts with its anchor heading); a whole-note
 * embed always gets a heading, so AC-4 is driven through a starting note
 * whose text does not begin with a heading. Warning position: the first line
 * of the note's body, `note.lines + 1` as for US-9.8.
 */

import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {InMemoryVaultCompiler} from '../../plugin/src/compiler.ts';
import type {CompileResult} from '../../plugin/src/compiler.ts';

type Files = Record<string, string>;

const FM = (...lines: string[]): string => `---\n${lines.join('\n')}\n---\n`;
const KEEP = '```o2t-keep\n```';
const BREAK = (rule: string): string => `\`\`\`o2t-break\n${rule}\n\`\`\``;
// The note is named as US-9.8's warnings name it: the file name with `.md`
// (`"Sect.md"` in us-9.8-break-block.test.ts). G2 wrote it without; corrected
// at G4 #157 (2026-12-08) for one convention across the compiler keys.
const NOT_BOOL = (note: string): string =>
  `The property typst-keep of "${note}.md" must be true or false; not carried`;
const NO_HEADING = (note: string): string =>
  `The property typst-keep of "${note}.md" has no heading to keep; not carried`;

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

/** Number of `o2t-keep` blocks in the output (quote prefixes ignored). */
function keeps(content: string): number {
  return (
    content.replace(/^> /gm, '').match(/^(`{3,}|~{3,})o2t-keep\n\1$/gm)
      ?.length ?? 0
  );
}

const messages = (r: CompileResult): string[] =>
  r.warningDetails.map((w) => w.message);

describe('US-9.9 AC-1 invalid values', () => {
  const rows: Array<[string, string[]]> = [
    ['"true" quoted', ['typst-keep: "true"']],
    ['yes', ['typst-keep: yes']],
    ['1', ['typst-keep: 1']],
    ['[true]', ['typst-keep: [true]']],
    ['a mapping', ['typst-keep:', '  a: true']],
  ];
  for (const [label, lines] of rows) {
    it(`US-9.9 AC-1: ${label} warns at the note's first line and carries nothing`, () => {
      const r = compile({
        'index.md': '# Book\n\n![[Sample Skill]]',
        'Sample Skill.md': `${FM(...lines)}Text.`,
      });
      assert.equal(keeps(r.content), 0, r.content);
      assert.deepEqual(messages(r), [NOT_BOOL('Sample Skill')]);
      assert.equal(r.warningDetails[0]!.file, 'Sample Skill.md');
      assert.equal(r.warningDetails[0]!.line, lines.length + 3);
    });
  }

  for (const value of ['false', 'null', '']) {
    it(`US-9.9 AC-1: "${value}" gives no block and no warning`, () => {
      const r = compile({
        'index.md': '# Book\n\n![[Sample Skill]]',
        'Sample Skill.md': `${FM(`typst-keep: ${value}`)}Text.`,
      });
      assert.equal(keeps(r.content), 0, r.content);
      assert.deepEqual(messages(r), []);
    });
  }

  it('US-9.9 AC-1: True and TRUE (YAML booleans) are carried', () => {
    for (const value of ['True', 'TRUE']) {
      const r = compile({
        'index.md': '# Book\n\n![[Sample Skill]]',
        'Sample Skill.md': `${FM(`typst-keep: ${value}`)}Text.`,
      });
      assert.equal(keeps(r.content), 1, r.content);
      assert.deepEqual(messages(r), []);
    }
  });
});

describe('US-9.9 AC-2 the block before the injected heading', () => {
  it('US-9.9 AC-2: whole-note embed — the block is the first block of the note, before its heading', () => {
    const r = compile({
      'index.md': '# Book\n\nIntro.\n\n![[Sample Skill]]\n\nAfter.',
      'Sample Skill.md': `${FM('typst-keep: true')}Text.`,
    });
    assert.ok(
      r.content.includes(`${KEEP}\n\n## Sample Skill\nText.`) ||
        r.content.includes(`${KEEP}\n## Sample Skill\nText.`),
      r.content,
    );
    assert.equal(keeps(r.content), 1, r.content);
    assert.ok(r.content.indexOf(KEEP) < r.content.indexOf('## Sample Skill'));
    assert.deepEqual(messages(r), []);
  });

  it('US-9.9 AC-2: link-list expansion under a heading — block before the injected heading', () => {
    const r = compile({
      'index.md':
        '# Book\n\n## Skills\n\n- [[Sample Skill]]\n- [[Other Skill]]',
      'Sample Skill.md': `${FM('typst-keep: true')}Text.`,
      'Other Skill.md': 'Other.',
    });
    assert.equal(keeps(r.content), 1, r.content);
    const keepAt = r.content.indexOf(KEEP);
    const headingAt = r.content.indexOf('Sample Skill\n');
    assert.ok(keepAt !== -1 && keepAt < headingAt, r.content);
    // Not before the other skill's heading.
    assert.ok(r.content.indexOf('Other Skill') > headingAt, r.content);
    assert.ok(!r.content.slice(0, keepAt).includes('Other Skill'), r.content);
  });

  it('US-9.9 AC-2: link-list expansion under a serialized query', () => {
    const r = compile({
      'index.md': [
        '# Book',
        '',
        '<!-- SerializedQuery: TABLE file.name FROM "skills" -->',
        '',
        '- [[Sample Skill]]',
        '',
        '<!-- SerializedQuery End -->',
      ].join('\n'),
      'Sample Skill.md': `${FM('typst-keep: true')}Text.`,
    });
    assert.equal(keeps(r.content), 1, r.content);
    assert.ok(
      r.content.indexOf(KEEP) < r.content.indexOf('Sample Skill\n'),
      r.content,
    );
  });

  it('US-9.9 AC-2: section embed — the block comes before the section’s heading', () => {
    const r = compile({
      'index.md': '# Book\n\n![[Sample Skill#Part]]',
      'Sample Skill.md': `${FM('typst-keep: true')}# Sample Skill\n\nIntro.\n\n## Part\n\nBody.`,
    });
    assert.equal(keeps(r.content), 1, r.content);
    assert.ok(r.content.indexOf(KEEP) < r.content.indexOf('Part'), r.content);
    assert.ok(r.content.indexOf(KEEP) < r.content.indexOf('Body.'), r.content);
    assert.ok(!r.content.includes('Intro.'), r.content);
  });

  it('US-9.9 AC-2: section embed inside a list item — the block is carried', () => {
    const r = compile({
      'index.md': '# Book\n\n- ![[Sample Skill#Part]]',
      'Sample Skill.md': `${FM('typst-keep: true')}# Sample Skill\n\n## Part\n\nBody.`,
    });
    assert.equal(keeps(r.content), 1, r.content);
    assert.ok(r.content.indexOf(KEEP) < r.content.indexOf('Part'), r.content);
  });

  it('US-9.9 AC-2: a [[Note#Section]] link-list entry carries the block', () => {
    const r = compile({
      'index.md': '# Book\n\n## Skills\n\n- [[Sample Skill#Part]]',
      'Sample Skill.md': `${FM('typst-keep: true')}# Sample Skill\n\n## Part\n\nBody.`,
    });
    assert.equal(keeps(r.content), 1, r.content);
    assert.ok(r.content.indexOf(KEEP) < r.content.indexOf('Body.'), r.content);
  });

  it('US-9.9 AC-2: the starting note — the block sits directly after the output frontmatter', () => {
    const r = compile({
      'index.md': `${FM('typst-preset: A5 print', 'typst-keep: true')}# Book\n\nText.`,
    });
    assert.ok(
      r.content.startsWith(`---\ntypst-preset: A5 print\n---\n${KEEP}`),
      r.content,
    );
    assert.equal(keeps(r.content), 1, r.content);
  });

  it('US-9.9 AC-2: with typst-break too — o2t-break, blank line, o2t-keep, blank line, content', () => {
    const r = compile({
      'index.md': '# Book\n\n![[Sample Skill]]',
      'Sample Skill.md': `${FM('typst-break: right', 'typst-keep: true')}Text.`,
    });
    assert.ok(
      r.content.includes(`${BREAK('right')}\n\n${KEEP}\n\n## Sample Skill`),
      r.content,
    );
  });

  it('US-9.9 AC-2: with typst-break on a section embed — same order', () => {
    const r = compile({
      'index.md': '# Book\n\n![[Sample Skill#Part]]',
      'Sample Skill.md': `${FM('typst-break: page', 'typst-keep: true')}# Sample Skill\n\n## Part\n\nBody.`,
    });
    assert.ok(r.content.includes(`${BREAK('page')}\n\n${KEEP}\n\n`), r.content);
    assert.ok(r.content.indexOf(KEEP) < r.content.indexOf('Part'), r.content);
  });

  it('US-9.9 AC-2: the two keys are independent — keep without break, break without keep', () => {
    const a = compile({
      'index.md': '# Book\n\n![[Sample Skill]]',
      'Sample Skill.md': `${FM('typst-keep: true')}Text.`,
    });
    assert.ok(!a.content.includes('o2t-break'), a.content);
    const b = compile({
      'index.md': '# Book\n\n![[Sample Skill]]',
      'Sample Skill.md': `${FM('typst-break: left')}Text.`,
    });
    assert.equal(keeps(b.content), 0, b.content);
    assert.ok(b.content.includes('o2t-break'), b.content);
  });
});

describe('US-9.9 AC-3 quoted embeds: no block', () => {
  it('US-9.9 AC-3: a whole note embedded in a quote gets no o2t-keep block, no warning', () => {
    const r = compile({
      'index.md': '# Book\n\n> ![[Sample Skill]]',
      'Sample Skill.md': `${FM('typst-keep: true')}## Sample Skill\n\nText.`,
    });
    assert.equal(keeps(r.content), 0, r.content);
    assert.deepEqual(messages(r), []);
  });

  it('US-9.9 AC-3: a section embedded in a quote gets no o2t-keep block', () => {
    const r = compile({
      'index.md': '# Book\n\n> ![[Sample Skill#Part]]',
      'Sample Skill.md': `${FM('typst-keep: true')}# Sample Skill\n\n## Part\n\nBody.`,
    });
    assert.equal(keeps(r.content), 0, r.content);
    assert.deepEqual(messages(r), []);
  });

  it('US-9.9 AC-3: o2t-break is unchanged inside a quote', () => {
    const r = compile({
      'index.md': '# Book\n\n> ![[Sample Skill]]',
      'Sample Skill.md': `${FM('typst-break: page', 'typst-keep: true')}## Sample Skill\n\nText.`,
    });
    assert.equal(keeps(r.content), 0, r.content);
    assert.equal(
      r.content.replace(/^> /gm, '').match(/^```o2t-break$/gm)?.length,
      1,
      r.content,
    );
  });
});

describe('US-9.9 AC-4 no heading to keep', () => {
  it('US-9.9 AC-4: a starting note whose text does not begin with a heading warns and carries nothing', () => {
    const r = compile({
      'index.md': `${FM('typst-keep: true')}Just text.\n\n## Later\n\nMore.`,
    });
    assert.equal(keeps(r.content), 0, r.content);
    assert.deepEqual(messages(r), [NO_HEADING('index')]);
    assert.equal(r.warningDetails[0]!.file, 'index.md');
    assert.equal(r.warningDetails[0]!.line, 4);
  });

  it('US-9.9 AC-4: a starting note that begins with a heading is carried, no warning', () => {
    const r = compile({
      'index.md': `${FM('typst-keep: true')}# Book\n\nText.`,
    });
    assert.equal(keeps(r.content), 1, r.content);
    assert.deepEqual(messages(r), []);
  });
});

describe('US-9.9 AC-5 repeats', () => {
  it('US-9.9 AC-5: a note embedded twice carries its block at both places', () => {
    const r = compile({
      'index.md': '# Book\n\n![[Sample Skill]]\n\nMiddle.\n\n![[Sample Skill]]',
      'Sample Skill.md': `${FM('typst-keep: true')}Text.`,
    });
    assert.equal(keeps(r.content), 2, r.content);
  });

  it('US-9.9 AC-5: a whole embed and a section embed of the same note each carry it', () => {
    const r = compile({
      'index.md':
        '# Book\n\n![[Sample Skill]]\n\nMiddle.\n\n![[Sample Skill#Part]]',
      'Sample Skill.md': `${FM('typst-keep: true')}# Sample Skill\n\n## Part\n\nBody.`,
    });
    assert.equal(keeps(r.content), 2, r.content);
  });
});

describe('US-9.9 AC-6 the guard (green today)', () => {
  it('US-9.9 AC-6: a vault without typst-keep compiles as before, byte for byte', () => {
    const r = compile({
      'index.md': '# Book\n\nIntro.\n\n![[Sect.md]]\n\n> ![[Quoted.md]]',
      'Sect.md': `${FM('typst-break: right', 'typst-keep: false')}## Sect\n\nText.`,
      'Quoted.md': '## Quoted\n\nQ.',
    });
    assert.equal(keeps(r.content), 0, r.content);
    assert.deepEqual(messages(r), []);
    assert.equal(
      r.content,
      `# Book\nIntro.\n\n${BREAK('right')}\n\n## Sect\nText.\n\n> **Quoted**\n>\n> ## Quoted\n>\n> Q.\n`,
    );
  });

  it('US-9.9 AC-6: a keyless note gives the same output as 0.28.0', () => {
    const r = compile({
      'index.md': '# Book\n\nIntro.\n\n![[Sect.md]]',
      'Sect.md': '## Sect\n\nText.',
    });
    assert.equal(r.content, '# Book\nIntro.\n\n## Sect\nText.\n', r.content);
    assert.deepEqual(messages(r), []);
  });
});

describe('US-9.9 AC-7 nothing else changes', () => {
  it('US-9.9 AC-7: typst-keep never reaches the output frontmatter', () => {
    const r = compile({
      'index.md': `${FM('typst-preset: A5 print', 'typst-keep: true')}# Book\n\nText.`,
    });
    assert.ok(
      r.content.startsWith('---\ntypst-preset: A5 print\n---\n'),
      r.content,
    );
    assert.ok(!r.content.includes('typst-keep'), r.content);
  });

  it('US-9.9 AC-7: the key is not printed in an entry note’s property rows', () => {
    const r = compile(
      {
        'index.md': '# Book\n\n![[Fen Hare]]',
        'Fen Hare.md': `${FM('might: 3', 'typst-keep: true')}Fast.`,
      },
      {entryMarkerKeys: ['might']},
    );
    assert.equal(keeps(r.content), 1, r.content);
    assert.ok(!r.content.includes('typst-keep'), r.content);
    const entry = r.content.match(/^```o2t-entry\n([\s\S]*?)^```$/m);
    assert.ok(entry !== null, r.content);
    assert.equal(entry[1], 'might: 3\n');
    // The keep block comes before the heading, the entry block after it.
    assert.ok(
      r.content.indexOf(KEEP) < r.content.indexOf('Fen Hare\n'),
      r.content,
    );
    assert.ok(
      r.content.indexOf('Fen Hare\n') < r.content.indexOf('```o2t-entry'),
      r.content,
    );
  });

  it('US-9.9 AC-7: the starting note with the key gives exactly one block', () => {
    const r = compile({
      'index.md': `${FM('typst-keep: true')}# Book\n\n## Part\n\nText.`,
    });
    assert.equal(keeps(r.content), 1, r.content);
  });
});
