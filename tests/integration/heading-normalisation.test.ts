/**
 * Tests for heading normalisation (US-7.1).
 *
 * Feature: optional `normaliseHeadings` compiler option.
 * When enabled, the numeric prefix of each embedded file's filename determines
 * the absolute heading depth that file occupies in the compiled output.
 * Files without a numeric prefix inherit parent_depth + 1.
 *
 * All tests use InMemoryVaultCompiler directly; the toggle is passed as a
 * compiler option rather than through the Obsidian settings UI.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryVaultCompiler } from '../../plugin/src/compiler.ts';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function compile(
  files: Record<string, string>,
  entry: string,
  normalise = true,
) {
  return new InMemoryVaultCompiler(files, { normaliseHeadings: normalise }).compile(entry);
}

// ---------------------------------------------------------------------------
// Toggle off — existing behaviour unchanged
// ---------------------------------------------------------------------------

describe('heading normalisation: toggle off', () => {
  it('when disabled, headings are not modified', () => {
    const files = {
      'index.md': '![[1.3.2 Magic.md]]',
      '1.3.2 Magic.md': '# Magic\n\n## Body Magic\n\nContent.',
    };
    const result = compile(files, 'index.md', false);
    assert.match(result.content, /^# Magic/m);
    assert.match(result.content, /^## Body Magic/m);
  });
});

// ---------------------------------------------------------------------------
// Prefix parsing
// ---------------------------------------------------------------------------

describe('heading normalisation: prefix depth parsing', () => {
  it('single-segment prefix → depth 1', () => {
    const files = {
      'index.md': '![[1 Overview.md]]',
      '1 Overview.md': '# Overview\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^# Overview/m);
  });

  it('two-segment prefix → depth 2', () => {
    const files = {
      'index.md': '![[1.3 Magic.md]]',
      '1.3 Magic.md': '# Magic\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^## Magic/m);
  });

  it('three-segment prefix → depth 3', () => {
    const files = {
      'index.md': '![[1.3.2 Magic.md]]',
      '1.3.2 Magic.md': '# Magic\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^### Magic/m);
  });

  it('four-segment prefix → depth 4', () => {
    const files = {
      'index.md': '![[1.3.2.1 Body Magic.md]]',
      '1.3.2.1 Body Magic.md': '# Body Magic\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^#### Body Magic/m);
  });

  it('leading zeros are stripped before counting (01.03.02 = depth 3)', () => {
    const files = {
      'index.md': '![[01.03.02 Magic.md]]',
      '01.03.02 Magic.md': '# Magic\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^### Magic/m);
  });

  it('file without numeric prefix inherits parent_depth + 1', () => {
    // root (depth 0) embeds unprefixed → depth 1
    const files = {
      'index.md': '![[Overview.md]]',
      'Overview.md': '# Overview\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^# Overview/m);
  });
});

// ---------------------------------------------------------------------------
// Heading replacement (option b)
// ---------------------------------------------------------------------------

describe('heading normalisation: heading replacement', () => {
  it('file first heading is replaced by filename-derived heading at prefix depth', () => {
    const files = {
      'index.md': '![[1.3.2 Magic.md]]',
      '1.3.2 Magic.md': '# Magic\n\nContent.',
    };
    const result = compile(files, 'index.md');
    // The heading text should be preserved (from filename minus prefix+ext)
    assert.match(result.content, /^### Magic/m);
    // Original h1 line must not appear as a bare # heading
    assert.doesNotMatch(result.content, /^# Magic/m);
  });

  it('filename text (prefix and extension stripped) is used as heading text', () => {
    const files = {
      'index.md': '![[2.1 Combat Rules.md]]',
      '2.1 Combat Rules.md': '# Combat Rules\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^## Combat Rules/m);
  });

  it('remaining headings are offset to preserve relative depth', () => {
    const files = {
      'index.md': '![[1.3.2 Magic.md]]',
      '1.3.2 Magic.md': '# Magic\n\n## Body Magic\n\n### Spells\n\nContent.',
    };
    const result = compile(files, 'index.md');
    // # Magic → ### Magic (depth 3, replaces original h1)
    // ## Body Magic → #### Body Magic (depth 4 = 3+1)
    // ### Spells → ##### Spells (depth 5 = 3+2)
    assert.match(result.content, /^### Magic/m);
    assert.match(result.content, /^#### Body Magic/m);
    assert.match(result.content, /^##### Spells/m);
  });

  it('original heading text is not duplicated after replacement', () => {
    const files = {
      'index.md': '![[1.3.2 Magic.md]]',
      '1.3.2 Magic.md': '# Magic\n\nContent.',
    };
    const result = compile(files, 'index.md');
    const matches = result.content.match(/Magic/g) ?? [];
    // Heading text appears once (in the normalised heading) + once in prose = 1 here since no prose
    assert.ok(matches.length <= 1, `"Magic" appeared ${matches.length} times, expected 1`);
  });

  it('file with no headings includes text as-is, no heading injected', () => {
    const files = {
      'index.md': '![[1.3.2 Magic.md]]',
      '1.3.2 Magic.md': 'Just some prose with no headings.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /Just some prose/);
    assert.doesNotMatch(result.content, /^#{1,6} /m);
  });

  it('text before the first heading is preserved and not affected by normalisation', () => {
    const files = {
      'index.md': '![[1.3 Overview.md]]',
      '1.3 Overview.md': 'Preamble text.\n\n# Overview\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /Preamble text\./);
    assert.match(result.content, /^## Overview/m);
  });

  it('multiple headings at the same shallowest level are all offset correctly', () => {
    const files = {
      'index.md': '![[1.2 Multi.md]]',
      '1.2 Multi.md': '# First\n\nProse.\n\n# Second\n\nMore prose.',
    };
    const result = compile(files, 'index.md');
    // First # is replaced by ## (depth 2); second # is shifted by same offset
    assert.match(result.content, /^## First/m);
    assert.match(result.content, /^## Second/m);
  });
});

// ---------------------------------------------------------------------------
// Absolute depth for prefixed files
// ---------------------------------------------------------------------------

describe('heading normalisation: absolute depth', () => {
  it('a prefixed file embedded from a shallow context uses its own prefix depth', () => {
    // 1 Overview.md (depth 1) embeds 1.3.2 Magic.md (depth 3) — not depth 2
    const files = {
      'index.md': '![[1 Overview.md]]',
      '1 Overview.md': '# Overview\n\n![[1.3.2 Magic.md]]',
      '1.3.2 Magic.md': '# Magic\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^# Overview/m);
    assert.match(result.content, /^### Magic/m);
  });
});

// ---------------------------------------------------------------------------
// Unprefixed files — relative (parent_depth + 1)
// ---------------------------------------------------------------------------

describe('heading normalisation: unprefixed file inheritance', () => {
  it('unprefixed file embedded from depth-1 context is placed at depth 2', () => {
    const files = {
      'index.md': '![[1 Overview.md]]',
      '1 Overview.md': '# Overview\n\n![[Details.md]]',
      'Details.md': '# Details\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^# Overview/m);
    assert.match(result.content, /^## Details/m);
  });

  it('unprefixed file embedded from depth-3 context is placed at depth 4', () => {
    const files = {
      'index.md': '![[1.3.2 Magic.md]]',
      '1.3.2 Magic.md': '# Magic\n\n![[Appendix.md]]',
      'Appendix.md': '# Appendix\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^### Magic/m);
    assert.match(result.content, /^#### Appendix/m);
  });
});

// ---------------------------------------------------------------------------
// Root file
// ---------------------------------------------------------------------------

describe('heading normalisation: root file', () => {
  it('root file headings are treated as level 1', () => {
    const files = {
      'index.md': '# Rulebook\n\n![[1.3.2 Magic.md]]',
      '1.3.2 Magic.md': '# Magic\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^# Rulebook/m);
    assert.match(result.content, /^### Magic/m);
  });
});

// ---------------------------------------------------------------------------
// Recursive embedding
// ---------------------------------------------------------------------------

describe('heading normalisation: recursive embedding', () => {
  it('three levels of prefixed nesting each use their own absolute depth', () => {
    const files = {
      'index.md': '![[1 Chapter.md]]',
      '1 Chapter.md': '# Chapter\n\n![[1.2 Section.md]]',
      '1.2 Section.md': '## Section\n\n![[1.2.3 Subsection.md]]',
      '1.2.3 Subsection.md': '# Subsection\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^# Chapter/m);
    assert.match(result.content, /^## Section/m);
    assert.match(result.content, /^### Subsection/m);
  });
});

// ---------------------------------------------------------------------------
// Section embeds — relative normalisation
// ---------------------------------------------------------------------------

describe('heading normalisation: section embed (relative)', () => {
  it('section embed normalises headings relative to the embedding file depth', () => {
    // Embedding context: root (depth 0), so section headings start at depth 1
    const files = {
      'index.md': '![[1.3.2 Magic.md#Body Magic]]',
      '1.3.2 Magic.md': '# Magic\n\n## Body Magic\n\n### Spells\n\nContent.',
    };
    const result = compile(files, 'index.md');
    // Root embeds a section; root is depth 0, so section's shallowest → depth 1
    assert.match(result.content, /^## Body Magic/m, 'section heading at embedding_depth+1');
    assert.match(result.content, /^### Spells/m);
  });

  it('same section embedded from a depth-2 file lands at depth 3', () => {
    const files = {
      'index.md': '![[1.2 Rules.md]]',
      '1.2 Rules.md': '# Rules\n\n![[1.3.2 Magic.md#Body Magic]]',
      '1.3.2 Magic.md': '# Magic\n\n## Body Magic\n\n### Spells\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^### Body Magic/m);
    assert.match(result.content, /^#### Spells/m);
  });
});

// ---------------------------------------------------------------------------
// Depth clamping — ceiling (h6)
// ---------------------------------------------------------------------------

describe('heading normalisation: ceiling clamping at h6', () => {
  it('headings that exceed level 6 are clamped to h6', () => {
    const files = {
      'index.md': '![[1.2.3.4.5.6 Deep.md]]',
      '1.2.3.4.5.6 Deep.md': '# Deep\n\n## Deeper\n\nContent.',
    };
    const result = compile(files, 'index.md');
    // depth 6: # → ###### (h6); ## would be h7 → clamped to h6
    assert.match(result.content, /^###### Deep/m);
    assert.match(result.content, /^###### Deeper/m);
  });

  it('ceiling clamping records a WarningDetail', () => {
    const files = {
      'index.md': '![[1.2.3.4.5.6 Deep.md]]',
      '1.2.3.4.5.6 Deep.md': '# Deep\n\n## Deeper\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.ok(result.warnings.length > 0, 'expected a clamping warning');
    assert.ok(
      result.warningDetails.some(d => d.message.toLowerCase().includes('clamp')),
      'WarningDetail should mention clamping',
    );
  });
});

// ---------------------------------------------------------------------------
// Depth clamping — floor (inversion)
// ---------------------------------------------------------------------------

describe('heading normalisation: floor clamping (heading inversion)', () => {
  it('a shallow-prefix file embedded in a deep context is clamped upward', () => {
    // 1.3.2 Magic.md (depth 3) embeds 1 Overview.md (depth 1, would invert)
    // → Overview clamped to depth 4 (parent_depth + 1)
    const files = {
      'index.md': '![[1.3.2 Magic.md]]',
      '1.3.2 Magic.md': '# Magic\n\n![[1 Overview.md]]',
      '1 Overview.md': '# Overview\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.match(result.content, /^### Magic/m);
    // Overview clamped to depth 4 (3+1), not depth 1
    assert.match(result.content, /^#### Overview/m);
    assert.doesNotMatch(result.content, /^# Overview/m);
  });

  it('floor clamping records a WarningDetail', () => {
    const files = {
      'index.md': '![[1.3.2 Magic.md]]',
      '1.3.2 Magic.md': '# Magic\n\n![[1 Overview.md]]',
      '1 Overview.md': '# Overview\n\nContent.',
    };
    const result = compile(files, 'index.md');
    assert.ok(
      result.warningDetails.some(d => d.message.toLowerCase().includes('clamp')),
      'WarningDetail should mention clamping',
    );
  });
});

// ---------------------------------------------------------------------------
// Interaction with auto-heading (US-6.1)
// ---------------------------------------------------------------------------

describe('heading normalisation: interaction with auto-heading', () => {
  it('does not produce a double heading when both normalisation and auto-heading are active', () => {
    const files = {
      'index.md': '![[1.3.2 Magic.md]]',
      '1.3.2 Magic.md': '# Magic\n\nContent.',
    };
    const result = compile(files, 'index.md');
    const headingMatches = (result.content.match(/^#{1,6} Magic/gm) ?? []);
    assert.strictEqual(headingMatches.length, 1, 'heading "Magic" should appear exactly once');
  });
});
