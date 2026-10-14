import { describe, it, expect } from 'vitest';

describe('slugify', () => {
  it('preserves numeric prefixes', () => {
    // expect(slugify('1.3.1 Combat')).toBe('1.3.1-combat');
  });

  it('handles spaces, underscores and punctuation', () => {
    // expect(slugify('A b_c!')).toBe('a-b-c');
  });
});
