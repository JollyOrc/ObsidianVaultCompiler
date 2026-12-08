/**
 * US-9.8 (Obsidian2Typst issue #100, story A): a note's `typst-break`
 * frontmatter key, carried into the compiled note as an `o2t-break` block.
 * The block's format is owned by its reader, Obsidian2Typst US-051 (SCAR-040);
 * this module reads the key and writes the block. Pure: no Obsidian import.
 */
import {parse} from 'yaml';
import {STRINGS} from './strings.ts';

/** US-9.8 AC-2: the block's info string. */
export const BREAK_BLOCK_LANG = 'o2t-break';

/** US-9.8 AC-2: the block as markdown, the rule as its only line. */
export function breakBlock(rule: string): string {
  return `\`\`\`${BREAK_BLOCK_LANG}\n${rule}\n\`\`\``;
}

const RULES = ['page', 'right', 'left'] as const;

/**
 * US-9.8 AC-1, US-9.9 AC-1: the note's frontmatter as a mapping — the one
 * YAML read of the `typst-break` and `typst-keep` keys (SCAR-017). Null
 * without frontmatter, when the YAML does not parse, or when it is not a
 * mapping (then neither key is read).
 */
export function frontmatterMapping(
  yaml: string | null,
): Record<string, unknown> | null {
  if (yaml === null) return null;
  let data: unknown;
  try {
    data = parse(yaml);
  } catch {
    return null;
  }
  return typeof data === 'object' && data !== null && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : null;
}

/** US-9.8 AC-1: what a note's frontmatter says about its break. */
export interface BreakKeyRead {
  /** A valid rule, lower case; absent when there is none. */
  rule?: string;
  /** The warning for an invalid or non-text value; absent when none. */
  warning?: string;
}

/**
 * US-9.8 AC-1: the top-level text key `typst-break` of `yaml` (the note's
 * frontmatter, null without one). A text is trimmed and case-folded; `page`,
 * `right` or `left` is a rule; empty, null or absent is no key; any other
 * text warns `The property typst-break of "<note>" is "<value>", not page,
 * right or left; not carried` (the note's name is filled in by the caller);
 * another type warns `Property typst-break must be text`. YAML that does not
 * parse, or is not a mapping, is no key.
 */
export function readBreakKey(
  yaml: string | null,
  noteName: string,
): BreakKeyRead {
  const data = frontmatterMapping(yaml);
  if (data === null) return {};
  const value = data['typst-break'];
  if (value === undefined || value === null) return {};
  if (typeof value !== 'string') {
    return {warning: STRINGS.reasons.propertyNotText('typst-break')};
  }
  const word = value.trim().toLowerCase();
  if (word === '') return {};
  return (RULES as readonly string[]).includes(word)
    ? {rule: word}
    : {warning: STRINGS.reasons.breakNotRule(noteName, value.trim())};
}
