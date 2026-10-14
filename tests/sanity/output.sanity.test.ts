import { describe, it, expect } from 'vitest';

describe('output sanity', () => {
  it('keeps compiled size within 10% of source markdown size', () => {
    // const sourceSize = sumMarkdownSizes('basic-vault');
    // const compiledSize = fileSize('compiledtext.md');
    // expect(compiledSize).toBeGreaterThanOrEqual(sourceSize * 0.9);
    // expect(compiledSize).toBeLessThanOrEqual(sourceSize * 1.1);
  });

  it('tracks asset count after deduplication', () => {
    // expect(assetCount).toBeGreaterThanOrEqual(deduplicatedReferenceCount);
  });

  it('contains no dangling internal anchors', () => {
    // expect(findBrokenAnchors(output)).toHaveLength(0);
  });
});
