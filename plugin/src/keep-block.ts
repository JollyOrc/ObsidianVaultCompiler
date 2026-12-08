/**
 * US-9.9 (Obsidian2Typst issue #100, story B follow-up): a note's
 * `typst-keep` frontmatter key, carried into the compiled note as an
 * `o2t-keep` block before the note's heading. The block's format is owned by
 * its reader, Obsidian2Typst US-053 (SCAR-040); this module reads the key and
 * writes the block. Pure: no Obsidian import.
 */
import {frontmatterMapping} from './break-block.ts';
import {STRINGS} from './strings.ts';

/** US-9.9 AC-2: the block's info string. */
export const KEEP_BLOCK_LANG = 'o2t-keep';

/** US-9.9 AC-2: the block as markdown, with an empty body. */
export function keepBlock(): string {
  return `\`\`\`${KEEP_BLOCK_LANG}\n\`\`\``;
}

/** US-9.9 AC-1: what a note's frontmatter says about keeping its section. */
export interface KeepKeyRead {
  /** True when the section is kept; absent otherwise. */
  keep?: true;
  /** The warning for a value that is not true or false; absent when none. */
  warning?: string;
}

/**
 * US-9.9 AC-1: the top-level key `typst-keep` of `yaml` (the note's
 * frontmatter, null without one). The YAML boolean `true` keeps; `false`,
 * null, empty or absent is nothing; any other value (a quoted "true", `yes`,
 * a number, a list, a mapping) warns `The property typst-keep of "<note>"
 * must be true or false; not carried`. YAML that does not parse, or is not a
 * mapping, is no key. Read independently of `typst-break`.
 */
export function readKeepKey(
  yaml: string | null,
  noteName: string,
): KeepKeyRead {
  const data = frontmatterMapping(yaml);
  if (data === null) return {};
  const value = data['typst-keep'];
  if (value === undefined || value === null || value === false) return {};
  if (value === true) return {keep: true};
  return {warning: STRINGS.reasons.keepNotBoolean(noteName)};
}
