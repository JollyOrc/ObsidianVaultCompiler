import {
  codeLines,
  codeRanges,
  decodeLink,
  inlineCodeRanges,
  inRanges,
  splitQuote,
  unclosedFence,
  titleFromBasename,
  tidyBlankLines,
  codeBlockMask,
  fencedBlocks,
  matchHeading,
  headingLevel,
  holdsSentence,
  isOneParagraph,
  startsWithHeading,
  stripLeadingHeading,
  splitFrontmatter,
  isMarkdownFilename,
  commentText,
  computeContentHash,
  encodeAssetPath,
  normalizeAssetFilename,
} from './utils.ts';
import {stringify} from 'yaml';
import {readNoteTarget} from './note-target.ts';
import {breakBlock, readBreakKey} from './break-block.ts';
import {keepBlock, readKeepKey} from './keep-block.ts';
import {STRINGS} from './strings.ts';
import {
  buildPlaceholder,
  mapAlt,
  mapAssetName,
  parseMapAssetRef,
  parseMapDirectives,
} from './textmapper.ts';
import {
  Outline,
  anchorText,
  encodeAnchor,
  headingKey,
  linkKey,
} from './anchors.ts';
import {
  detailBlockText,
  detailPlan,
  entryBlock,
  entryData,
  flattenLinks,
  headingForm,
  imageLink,
} from './entries.ts';
import {
  encounterBlockText,
  encounterType,
  findEncounterCallouts,
  readEncounterCallout,
} from './encounters.ts';
import type {EncounterRow, EncounterTarget} from './encounters.ts';
import type {DetailItem} from './entries.ts';
import type {Heading} from './anchors.ts';

/**
 * US-2.3 | AC-3 to AC-7: the headings of the assembled document and the parts
 * of it each note fills (by sentinel), for link conversion.
 */
interface DocOutline {
  headings: Array<{
    level: number;
    text: string;
    offset: number;
    region: number;
  }>;
  /** Whether the line holding `pos` is a heading line. */
  isHeadingLine(pos: number): boolean;
  /** The parts filled by note `path`, in document order. */
  regionsOf(path: string): number[];
  /** The innermost part filled by note `path` around `pos`, or -1. */
  regionAt(pos: number, path: string): number;
  /** The first heading inside part `region`, or -1. */
  firstHeadingIn(region: number): number;
}

/** US-2.3: where a link is and what link conversion knows at that moment. */
interface LinkPlace {
  doc: DocOutline;
  /** Heading texts before links in headings were converted (by heading). */
  sourceTexts: string[];
  /** True while links on heading lines are converted. */
  headingLines: boolean;
  offset: number;
  source: string;
  /** US-9.5 | AC-8, AC-13: the place to report, where the text has no marker (a detail value: the key's line). */
  location?: {file: string; line: number};
}

/**
 * US-2.6 | AC-3, AC-4: the destination of `![alt](…)` — `<…>` or the text up to
 * the first space — and the title written after it (`"…"` or `'…'`), with the
 * spaces in front of it, so it can be written back as it was. Every step that
 * reads an image's destination uses this.
 */
export function parseEmbedDestination(raw: string): {
  path: string;
  title: string;
} {
  const text = raw.trim();
  const match = text.match(/^(?:<([^>]*)>|(\S+))(\s+(?:"[^"]*"|'[^']*'))?$/);
  if (!match) return {path: text, title: ''};
  return {path: match[1] ?? match[2], title: match[3] ?? ''};
}

/**
 * US-2.3 | AC-1: a wiki link `[[target|display]]` or a markdown link
 * `[text](target)` (not an embed); a markdown target may hold one level of
 * balanced brackets as written (`(#Rules%20(optional))`, measured D1).
 */
const LINK =
  /(?<!!)\[\[([^\]|]+)(?:\|([^\]]*))?\]\]|(?<!!)\[([^\]]*)\]\(((?:[^()]|\([^()]*\))+)\)/g;

/**
 * US-1.4 | AC-1: where a note starts in the assembled document counts as a
 * blank line when finding code — a note starts fresh, as on its own. Where
 * it ends does not: there the embedding note goes on after its embed line.
 */
const isProvenanceLine = (line: string) => /^<!-- __vs__:.*? -->$/.test(line);

/** US-1.5 | AC-10: a begin or end provenance line, which never gets a quote prefix. */
const isSentinelLine = (line: string) => /^<!-- __v[se]__:.*? -->$/.test(line);

/** US-1.5 | Definitions: a line body that is exactly one embed (either syntax). */
const SOLE_EMBED =
  /^[ \t]*(!\[\[[^\]|]+(?:\|[^\]]*)?\]\]|!\[[^\]]*\]\([^)]+\))[ \t]*$/;

/** US-8.4 | AC-5: the location markers of `markLinks`. */
const LINE_MARKER = /<!-- __vl__:\d+:.*? -->/g;

/**
 * US-9.9 AC-4: true when the first non-blank line of `content` (line markers
 * and provenance lines ignored) is a heading — the heading an `o2t-keep`
 * block before it keeps.
 */
function firstLineIsHeading(content: string): boolean {
  for (const raw of content.split('\n')) {
    const line = raw.replace(LINE_MARKER, '');
    if (line.trim() === '' || isSentinelLine(line.trim())) continue;
    return matchHeading(line) !== null;
  }
  return false;
}

/**
 * US-8.4 | AC-5: replaces every match of `pattern` in `content` (default: by
 * nothing) and keeps `lineMap` — the source line of each line — in step: the
 * lines a match spans become the lines of its replacement, all mapped to the
 * line the match starts on. US-1.4 | AC-2: a match that starts inside code
 * (a block shown inside another code block) is kept.
 */
function replaceKeepingLines(
  content: string,
  lineMap: number[],
  pattern: RegExp,
  replacement = '',
): {content: string; lineMap: number[]} {
  const newlines = (text: string) => (text.match(/\n/g) ?? []).length;
  const pieces: string[] = [];
  const map = [lineMap[0]];
  let inputLine = 0;
  let last = 0;
  // Text kept as it is: each newline starts the next input line.
  const copy = (text: string) => {
    pieces.push(text);
    for (let k = newlines(text); k > 0; k--) map.push(lineMap[++inputLine]);
  };
  const code = codeRanges(content);
  for (const match of content.matchAll(pattern)) {
    if (inRanges(code, match.index ?? 0)) continue;
    copy(content.slice(last, match.index));
    const startLine = inputLine;
    pieces.push(replacement);
    for (let k = newlines(replacement); k > 0; k--)
      map.push(lineMap[startLine]);
    // The text after the match continues the line the match started on.
    inputLine += newlines(match[0]);
    last = (match.index ?? 0) + match[0].length;
  }
  copy(content.slice(last));
  return {content: pieces.join(''), lineMap: map};
}

/** US-5.1 | AC-F: the only table of the languages whose blocks are removed. */
const CONTROL_LANGUAGES = new Set([
  'meta-bind-embed',
  'leaflet',
  'calendarium',
  'compressed-json',
  'dataview',
  'dataviewjs',
]);

/**
 * US-5.1 | AC-F; US-8.4 | AC-5: removes every closed fenced block whose
 * language (the first word of its info string) is in `CONTROL_LANGUAGES`,
 * found by the one fence parser (`fencedBlocks`): backtick and tilde fences,
 * a closing fence at least as long as the opening one, blocks in quotes.
 * A block outside a quote leaves one empty line, so the text around it stays
 * apart; a block in a quote leaves nothing, so no empty `>` line is left.
 * An unclosed block is kept and reported by US-1.4 AC-6. A control block
 * shown inside another code block is code, never a block of its own.
 */
function removeControlBlocks(
  content: string,
  lineMap: number[],
): {content: string; lineMap: number[]} {
  const lines = content.split('\n');
  const removed = fencedBlocks(lines).filter(
    (block) =>
      block.closed &&
      CONTROL_LANGUAGES.has(block.info.split(/\s/)[0].toLowerCase()),
  );
  if (removed.length === 0) return {content, lineMap};
  const out: string[] = [];
  const map: number[] = [];
  let at = 0;
  for (const block of removed) {
    for (; at < block.start; at++) {
      out.push(lines[at]);
      map.push(lineMap[at]);
    }
    if (block.depth === 0) {
      out.push('');
      map.push(lineMap[block.start]);
    }
    at = block.end + 1;
  }
  for (; at < lines.length; at++) {
    out.push(lines[at]);
    map.push(lineMap[at]);
  }
  return {content: out.join('\n'), lineMap: map};
}

/** US-2.6 | AC-1, AC-2: true for `http://` and `https://` addresses, in any case. */
export function isWebAddress(target: string): boolean {
  return /^https?:\/\//i.test(target.trim());
}

/**
 * Interface for an external renderer that can convert a text-mapper code block
 * into a PNG asset in the vault.
 */
export interface TextMapperRenderer {
  /** Returns true when the renderer is ready (desktop runtime present, etc.). */
  isAvailable(): boolean;
  /**
   * Render `code` and write the PNG to `assetPath` inside the vault.
   * Should be idempotent: if the asset already exists this is a no-op.
   */
  render(code: string, assetPath: string): Promise<void>;
}

export interface CompilerOptions {
  enableTextMapper: boolean;
  assetFolder: string;
  resolve?: (raw: string, currentFile: string) => string | null;
  /** Optional renderer used by compileAsync to produce PNG assets for text-mapper blocks. */
  renderer?: TextMapperRenderer;
  /** When true, heading levels in embedded files are normalised according to their filename prefixes. */
  normaliseHeadings?: boolean;
  /** US-4.8 | AC-6: font key for map PNG names; absent → the default key of `mapAssetName`. */
  mapFontKey?: string;
  /**
   * US-3.1 "Output folder", US-0.4: vault-relative folders whose files don't
   * exist for link resolution (`foldersToIgnore`); absent or `[]` → none.
   */
  ignoredFolders?: string[];
  /** US-9.1 | AC-1, AC-2: keys that make a note an entry (lower case); absent or `[]` → off. */
  entryMarkerKeys?: string[];
  /** US-9.1 | AC-4: keys left out of the block (lower case); absent → `ENTRY_EXCLUDE_DEFAULT`. */
  entryExcludeKeys?: string[];
  /** US-9.2: keys whose value is an image (lower case); absent → `['illustration']`. Used by #112. */
  entryAssetKeys?: string[];
  /**
   * US-9.5 | AC-1, AC-2, AC-4: keys that make a note a detail note and are the
   * only ones its `o2t-details` block holds, in this order (lower case);
   * absent or `[]` → off.
   */
  detailMarkerKeys?: string[];
  /** US-9.6: the callout type of an encounter list, as typed; trimmed, without case; empty or absent → off. */
  encounterCalloutType?: string;
  /** US-9.4: folders whose notes must be compiled, as typed; absent or `[]` → off. Used by #114. */
  expectCompiledFolders?: string[];
}

/** US-2.1; US-9.2 | AC-5: the only list of the file types copied as images. */
const IMAGE_FILE = /\.(png|jpg|jpeg|gif|svg|webp|bmp|ico)$/i;

/** Epic 9 | Settings: the default of `entryExcludeKeys`. */
export const ENTRY_EXCLUDE_DEFAULT = ['aliases', 'cssclasses', 'publish'];

/** Epic 9 | Settings: the default of `entryAssetKeys`. */
export const ENTRY_ASSET_DEFAULT = ['illustration'];

/** US-9.5 | AC-8: a detail block waiting for the link step: its note and its values. */
interface PendingDetails {
  path: string;
  items: DetailItem[];
}

/**
 * US-9.1 | AC-3, AC-11: the line that holds an entry block's place while the
 * note is assembled. No step reads it as Markdown (an HTML comment of its own
 * kind, not a sentinel); `insertEntryBlocks` replaces it last.
 */
const ENTRY_PLACEHOLDER = /^<!-- __ventry__:(\d+) -->\n(?:[ \t]*\n)*/gm;

/**
 * US-9.6 | AC-6, AC-8: the line that holds an encounter block's place where
 * its callout stood. Like `ENTRY_PLACEHOLDER` no step reads it; unlike it,
 * the lines after it stay as they are.
 */
const ENCOUNTER_PLACEHOLDER = /^<!-- __vencounter__:(\d+) -->(\n?)/gm;

/**
 * US-3.1 "Output folder": true when `path` lies in one of `folders` or below
 * it, compared by whole path segments (`Outline/x` is not in `Out`).
 */
export function inIgnoredFolder(
  path: string,
  folders: readonly string[],
): boolean {
  return folders.some(
    (folder) => path === folder || path.startsWith(`${folder}/`),
  );
}

/** US-6.3 | AC-4: what an embed needs to know about the line it sits on. */
interface EmbedContext {
  /** Depth of the embedding file (0 for the root file). */
  depth: number;
  /** Output level of the last original heading above this line; 0 if none. */
  lastOriginal: number;
  /** Line number in the embedding file's processed content, for warnings. */
  line: number;
  /** US-1.5: the embed is part of a quote, so the note is a quotation. */
  quoted: boolean;
  /** US-1.6: the embed's line holds text besides embeds (`holdsSentence`). */
  inSentence: boolean;
}

/** US-1.6 | AC-6: the warning for a note in a sentence that is not one paragraph. */
const NOT_ONE_PARAGRAPH =
  'Note embedded in a sentence is not one paragraph; embedded as a block';

/** US-6.5 | Definitions: the single embed of a pass-through wrapper. */
interface PassThrough {
  rawPath: string;
  target: string;
  anchor: string | null;
  /** US-8.5 | AC-3: the ambiguity message of the embed, reported by the caller. */
  ambiguity: string | null;
  /** US-6.5 | AC-12: the embed's line in the wrapper as stored (US-8.4 AC-5). */
  line: number;
}

/** US-8.4 | AC-5, AC-6: a note of the vault and a line of it as stored. */
interface Place {
  file: string;
  line: number;
}

export interface WarningDetail {
  message: string;
  link: string;
  file: string;
  line: number;
}

export interface CompileResult {
  content: string;
  warnings: string[];
  warningDetails: WarningDetail[];
  stats: {
    filesProcessed: number;
    assetsCopied: number;
    assetsDeduplicated: number;
    missingReferences: number;
    mapsRendered?: number;
    mapsDeduplicated?: number;
  };
}

interface ResolvedTarget {
  path: string;
  anchor: string | null;
  missing: boolean;
  /**
   * US-8.5 | AC-3: `Ambiguous filename <name>; using <path>` when the bare
   * name matched several files, else null. `resolve` never reports it.
   */
  ambiguity: string | null;
}

export class InMemoryVaultCompiler {
  private files = new Map<string, string>();

  get sourceToAssetMap(): ReadonlyMap<string, string> {
    return this.sourceToAsset;
  }

  get assetNames(): ReadonlySet<string> {
    return this.usedAssetNames;
  }
  private options: CompilerOptions;
  private processedStack: string[] = [];
  private sourceToAsset = new Map<string, string>();
  private usedAssetNames = new Set<string>();
  private headingMap = new Map<string, string>();
  private warnings: string[] = [];
  private warningDetails: WarningDetail[] = [];
  /** US-1.4 | AC-6: problems already reported by `reportOnce`. */
  private reported = new Set<string>();
  private stats = {
    filesProcessed: 0,
    assetsCopied: 0,
    assetsDeduplicated: 0,
    missingReferences: 0,
  };

  constructor(
    files: Record<string, string>,
    options?: Partial<CompilerOptions>,
  ) {
    this.options = {
      enableTextMapper: true,
      assetFolder: 'assets',
      ...options,
    };
    // US-3.1 "Output folder": a file in an output folder is never read, found
    // or counted, so every lookup below skips it.
    const ignored = (this.options.ignoredFolders ?? []).map((folder) =>
      this.norm(folder).replace(/^\/+|\/+$/g, ''),
    );
    Object.entries(files).forEach(([path, content]) => {
      const key = this.norm(path);
      if (!inIgnoredFolder(key, ignored)) this.files.set(key, content);
    });
  }

  compile(startFile: string): CompileResult {
    const root = this.norm(startFile);
    if (!this.files.has(root)) {
      throw new Error(`Starting file not found: ${startFile}`);
    }
    this.root = root;
    const assembled = this.processMarkdown(root, false);
    const converted = this.sanitizeOutput(this.convertLinks(assembled));
    this.reportEncounters(converted);
    this.reportNotCompiled();
    return {
      content:
        this.presetFrontmatter() +
        this.insertEntryBlocks(tidyBlankLines(this.stripSentinels(converted))),
      warnings: this.warnings,
      warningDetails: [...this.warningDetails],
      stats: {...this.stats},
    };
  }

  /**
   * US-7.5 | AC-4: the output's frontmatter, `typst-preset` of the starting
   * note only, or nothing when the note has none (0.26.0 output).
   */
  private presetFrontmatter(): string {
    const {preset} = readNoteTarget(this.readNote(this.root).yaml);
    return preset === undefined
      ? ''
      : `---\n${stringify({'typst-preset': preset}, {lineWidth: 0})}---\n`;
  }

  /**
   * Like `compile`, but also invokes the optional `renderer` to produce PNG
   * assets for every text-mapper block.  Blocks with the same source hash are
   * only rendered once (deduplicated by hash). Falls back to an HTML comment
   * placeholder when the renderer is unavailable or throws.
   */
  async compileAsync(startFile: string): Promise<CompileResult> {
    const root = this.norm(startFile);
    if (!this.files.has(root)) {
      throw new Error(`Starting file not found: ${startFile}`);
    }

    this.root = root;
    const assembled = this.processMarkdown(root, false);
    const linked = this.convertLinks(assembled);

    // Collect all text-mapper asset references (assets/textmapper/<hash>_<key>.png)
    // and optionally render them.
    const renderer = this.options.renderer;
    let mapsRendered = 0;
    let mapsDeduplicated = 0;

    // Track which hashes we have already (attempted to) render so we don't
    // call the renderer twice for the same source block.
    const renderedHashes = new Set<string>();

    // Replace each image reference to a textmapper PNG with either the real
    // asset path (after rendering) or a placeholder comment.
    const processed = await this.replaceTextMapperRefs(
      linked,
      async (assetRef, code, offset) => {
        // assetRef is e.g. "assets/textmapper/abc123_2cb44a0b.png" (US-4.8 AC-6).
        const parsed = parseMapAssetRef(assetRef);
        const hash = parsed ? `${parsed.hash}_${parsed.key}` : assetRef;

        if (renderedHashes.has(hash)) {
          mapsDeduplicated += 1;
          return assetRef; // already rendered; reuse the same asset path
        }
        renderedHashes.add(hash);

        // US-8.4 | AC-6: the first place of the map, read before the first await.
        const place = this.mapPlace(linked, offset, assetRef);
        if (!renderer || !renderer.isAvailable()) {
          this.warnings.push('Warning: TextMapper renderer not available');
          this.warningDetails.push({
            message: 'TextMapper renderer not available',
            link: assetRef,
            ...place,
          });
          return buildPlaceholder(code, 'TextMapper renderer not available');
        }

        try {
          await renderer.render(code, assetRef);
          mapsRendered += 1;
          return assetRef;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.warnings.push(`Warning: TextMapper render failed: ${msg}`);
          this.warningDetails.push({
            message: `TextMapper render failed: ${msg}`,
            link: assetRef,
            ...place,
          });
          return buildPlaceholder(code, msg);
        }
      },
    );

    const stripped = tidyBlankLines(
      this.stripSentinels(this.sanitizeOutput(processed)),
    );
    this.reportEncounters(stripped);
    const sanitized = this.insertEntryBlocks(stripped);
    // US-9.4 | AC-4: after every other row, as in `compile`.
    this.reportNotCompiled();
    return {
      content: this.presetFrontmatter() + sanitized,
      warnings: this.warnings,
      warningDetails: [...this.warningDetails],
      stats: {...this.stats, mapsRendered, mapsDeduplicated},
    };
  }

  /**
   * Walk over `content` replacing each `![alt](assets/textmapper/<hash>_<key>.png)`
   * reference by calling `replacer(assetRef, code)`.  `code` is recovered from
   * the in-memory text-mapper source map built during processMarkdown.
   */
  private async replaceTextMapperRefs(
    content: string,
    replacer: (
      assetRef: string,
      code: string,
      offset: number,
    ) => Promise<string>,
  ): Promise<string> {
    // Regex matches image embeds that point at a textmapper asset.
    const pattern = /!\[([^\]]*)\]\((assets\/textmapper\/[^)]+\.png)\)/g;
    const parts: (string | Promise<string>)[] = [];
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(content)) !== null) {
      parts.push(content.slice(last, m.index));
      const alt = m[1];
      const assetRef = m[2];
      const code = this.textMapperSources.get(assetRef) ?? '';
      const replacement = replacer(assetRef, code, m.index).then((r) => {
        // If the replacer returned a plain asset path, re-wrap as an image tag.
        if (r.startsWith('assets/')) {
          return `![${alt}](${r})`;
        }
        // Otherwise it's a placeholder / comment.
        return r;
      });
      parts.push(replacement);
      last = m.index + m[0].length;
    }
    parts.push(content.slice(last));
    return (await Promise.all(parts)).join('');
  }

  // Maps assetRef → original code block source so compileAsync can invoke the renderer.
  private textMapperSources = new Map<string, string>();

  /**
   * US-8.4 | AC-6: the opening fence of each map, by `<note>\n<assetRef>`
   * (first fence in that note) and by `<assetRef>` (first fence read).
   */
  private mapPlaces = new Map<string, Place>();

  /**
   * US-8.4 | AC-6: the note and fence line of the map image at `offset` of
   * the assembled `content`: the note whose part holds the image, else the
   * first fence read for that map.
   */
  private mapPlace(content: string, offset: number, assetRef: string): Place {
    const note = this.noteAt(content, offset);
    return (
      (note !== null
        ? this.mapPlaces.get(`${note}\n${assetRef}`)
        : undefined) ??
      this.mapPlaces.get(assetRef) ?? {file: this.root, line: 1}
    );
  }

  private norm(path: string): string {
    return path
      .replace(/\\/g, '/')
      .replace(/\/+/g, '/')
      .replace(/^\//, '')
      .replace(/\/$/, '');
  }

  private basename(path: string): string {
    const parts = this.norm(path).split('/');
    return parts[parts.length - 1];
  }

  private parent(path: string): string {
    const parts = this.norm(path).split('/');
    parts.pop();
    return parts.join('/');
  }

  private join(base: string, relative: string): string {
    if (relative.startsWith('/')) {
      return this.norm(relative);
    }
    const baseParts = this.norm(base).split('/').filter(Boolean);
    const relParts = relative.split('/');
    const result = [...baseParts];
    for (const part of relParts) {
      if (part === '' || part === '.') continue;
      if (part === '..') {
        result.pop();
      } else {
        result.push(part);
      }
    }
    return result.join('/');
  }

  /**
   * US-3.1 | AC-1 to AC-4; US-8.5 | AC-1, AC-3: finds the file a link points
   * at — the plugin's lookup (Obsidian's link database) first, then the path
   * as written (absolute or relative, case-insensitive, with or without
   * `.md`), then the bare name anywhere in the vault (lexicographically
   * smallest path). It reports nothing and counts nothing: the step that uses
   * the link reports a missing target or `ambiguity`.
   */
  private resolve(raw: string, currentFile: string): ResolvedTarget {
    if (this.options.resolve) {
      const resolvedPath = this.options.resolve(raw.trim(), currentFile);
      // US-3.1 "Output folder": Obsidian's answer counts only for a file the
      // compiler knows; one in an output folder falls through to the search.
      if (resolvedPath && this.files.has(this.norm(resolvedPath))) {
        let anchor: string | null = null;
        let link = raw.trim();
        if (link.includes('#')) {
          const split = link.split('#');
          link = split[0];
          anchor = decodeLink(split.slice(1).join('#'));
        }
        const path = this.norm(resolvedPath);
        const local = decodeLink(link);
        const ambiguity =
          this.directMatch(local, currentFile) === null
            ? this.ambiguityOf(local, path)
            : null;
        return {path, anchor, missing: false, ambiguity};
      }
    }

    let link = decodeLink(raw.trim());
    let anchor: string | null = null;
    if (link.includes('#')) {
      const split = link.split('#');
      link = split[0];
      anchor = split.slice(1).join('#');
    }

    const direct = this.directMatch(link, currentFile);
    if (direct !== null) {
      return {path: direct, anchor, missing: false, ambiguity: null};
    }

    const matches = this.basenameMatches(link);
    if (matches.length > 0) {
      const chosen = matches[0];
      return {
        path: chosen,
        anchor,
        missing: false,
        ambiguity: this.ambiguityOf(link, chosen),
      };
    }
    return {path: link, anchor, missing: true, ambiguity: null};
  }

  /**
   * US-3.1 | AC-1, AC-2; US-8.5 | AC-3: the file at `link` as written —
   * exact, from the note's folder or the vault root, case-insensitive, or
   * with `.md` added — or null.
   */
  private directMatch(link: string, currentFile: string): string | null {
    const currentDir = this.parent(currentFile);
    const directCandidates = [
      link,
      this.join(currentDir, link),
      this.join('', link),
    ];
    for (const candidate of directCandidates) {
      const normalized = this.norm(candidate);
      if (this.files.has(normalized)) {
        return normalized;
      }
      // Case-insensitive exact.
      const exactInsensitive = [...this.files.keys()].find(
        (k) => k.toLowerCase() === normalized.toLowerCase(),
      );
      if (exactInsensitive) {
        return exactInsensitive;
      }
      // Append markdown extension for targets without a recognized extension.
      if (!/\.[A-Za-z0-9]+$/.test(normalized)) {
        const withMd = normalized + '.md';
        if (this.files.has(withMd)) {
          return withMd;
        }
      }
    }
    return null;
  }

  /**
   * US-3.1 | AC-3, AC-4: the name a bare link is searched by — its basename,
   * with `.md` when it has no extension.
   */
  private targetBasename(link: string): string {
    const base = this.basename(link) || link;
    return /\.[A-Za-z0-9]+$/.test(base) ? base : base + '.md';
  }

  /**
   * US-3.1 | AC-3, AC-4: every vault file whose basename is the link's
   * (case-insensitive), sorted, so the first one wins.
   */
  private basenameMatches(link: string): string[] {
    const targetBase = this.targetBasename(link).toLowerCase();
    return [...this.files.keys()]
      .filter((key) => this.basename(key).toLowerCase() === targetBase)
      .sort();
  }

  /**
   * US-8.5 | AC-3: the ambiguity message for a bare link that was resolved to
   * `chosen` — by the compiler or by Obsidian — when its name matches more
   * than one vault file; else null.
   */
  private ambiguityOf(link: string, chosen: string): string | null {
    if (this.basenameMatches(link).length < 2) return null;
    return `Ambiguous filename ${this.targetBasename(link)}; using ${chosen}`;
  }

  /**
   * US-8.5 | AC-2: reports one problem — one `warnings` entry and one
   * `warningDetails` entry with the same message.
   */
  private report(
    message: string,
    link: string,
    file: string,
    line: number,
  ): void {
    this.warnings.push(`Warning: ${message}`);
    this.warningDetails.push({message, link, file, line});
  }

  /**
   * US-1.4 | AC-6: reports a problem of a note once, however often the note
   * is processed (embedded twice, or for a section embed).
   */
  private reportOnce(
    message: string,
    link: string,
    file: string,
    line: number,
  ): void {
    const key = `${message}\u0000${file}\u0000${line}`;
    if (this.reported.has(key)) return;
    this.reported.add(key);
    this.report(message, link, file, line);
  }

  /**
   * US-5.2 | AC-1: the text of a note as every rule sees it, with its YAML
   * frontmatter removed. The only place that reads note text from `files`
   * (a text check in the frontmatter tests keeps it so). `lines` is the
   * number of source lines removed, for warning line numbers (AC-12).
   */
  private readNote(path: string): {
    body: string;
    lines: number;
    yaml: string | null;
  } {
    return splitFrontmatter(this.files.get(path)!);
  }

  /**
   * US-9.1 | AC-3: the blocks of this compile, by placeholder number. A
   * detail block (US-9.5) is a `PendingDetails` until the link step has
   * converted the links of its values (AC-8); then it is its text.
   */
  private entryBlocks: Array<string | PendingDetails> = [];

  /** US-9.4 | AC-3: the starting file, and the notes seen whole, as a section or quoted. */
  private root = '';
  private seenWhole = new Set<string>();
  private seenSection = new Set<string>();
  private seenQuoted = new Set<string>();

  /**
   * US-9.4 | AC-1 to AC-4: after compiling, one row per note in
   * `expectCompiledFolders` that no whole-note embed brought in, sorted by
   * vault path, after every other row; a folder value that is not a vault
   * folder gives `Folder not found in the vault: <value>` instead. Values:
   * `\` read as `/`; leading and trailing `/` dropped (`/` alone is the whole
   * vault); a value naming no vault folder (`..`, a drive letter, a typo) is
   * not found; folders match by whole path
   * segments, case as stored. The starting file, files under the output
   * folders (never in `files`) and `*.excalidraw.md` are left out.
   */
  private reportNotCompiled(): void {
    const folders: string[] = [];
    for (const value of this.options.expectCompiledFolders ?? []) {
      const folder = value.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      // `..` and drive letters are never vault folders, so they are not found.
      const exists =
        folder === '' ||
        [...this.files.keys()].some((key) => key.startsWith(`${folder}/`));
      if (exists) folders.push(folder);
      else this.report(`Folder not found in the vault: ${value}`, value, '', 0);
    }
    if (folders.length === 0) return;
    const notes = [...this.files.keys()]
      .filter((key) => /\.md$/i.test(key) && !/\.excalidraw\.md$/i.test(key))
      .filter((key) => key !== this.root && !this.seenWhole.has(key))
      .filter((key) =>
        folders.some((folder) => folder === '' || key.startsWith(`${folder}/`)),
      )
      .sort();
    for (const note of notes) {
      const how = this.seenSection.has(note)
        ? 'Not compiled (section embed only)'
        : this.seenQuoted.has(note)
          ? 'Not compiled (quoted only)'
          : 'Not compiled';
      this.report(how, note, note, 0);
    }
  }

  /** US-9.3 | AC-2: the entry notes a whole-note embed has compiled, by vault path. */
  private compiledEntries = new Set<string>();

  /**
   * US-9.3 | AC-1 to AC-5: for a whole-note embed of `path` written in
   * `file` on `line`: when `path` is an entry note already compiled, reports
   * `Duplicate entry omitted` and returns the comment line that replaces
   * the embed; else null. Only the set of compiled entries is read, so a
   * note seen first in a quote or as a section never counts (AC-3), and the
   * circular check, which runs before the note is compiled, comes first
   * (AC-4).
   */
  private repeatOf(path: string, file: string, line: number): string | null {
    if (!this.compiledEntries.has(path)) return null;
    // Read through readNote (US-5.2 AC-1); `line` counts the frontmatter too.
    const note = this.files.has(file)
      ? this.readNote(file)
      : {body: '', lines: 0};
    const source = note.body.split('\n')[line - 1 - note.lines] ?? '';
    const written = source.trim().replace(/^(?:[-*+]|\d+\.)\s+/, '');
    this.report('Duplicate entry omitted', written, file, line);
    const name = this.basename(path).replace(/\.md$/i, '');
    return `\n<!-- repeat of "${commentText(name)}" omitted -->\n`;
  }

  /** US-9.3 | AC-5: the 1-based line of `file` (as stored) that holds `text` first; 0 if none. */
  private sourceLineOf(file: string, text: string): number {
    if (!this.files.has(file)) return 0;
    const note = this.readNote(file);
    const index = note.body
      .split('\n')
      .findIndex((line) => line.includes(text));
    return index === -1 ? 0 : index + 1 + note.lines;
  }

  /**
   * US-9.1 | AC-2, AC-9, AC-12: the entry block of a note brought in by a
   * whole-note embed, or null; its warnings name the note and the line.
   */
  /**
   * Epic 9 | Settings: the keys never written as entry property rows — the
   * setting (or its default). Compiler keys (`typst-break`, `typst-preset`,
   * `typst-keep`, any `typst-` key) are left out by `entryBlock` itself
   * (US-9.1 AC-4 amended 2026-12-08, US-9.9 AC-7).
   */
  private entryExcludeKeys(): string[] {
    return [...(this.options.entryExcludeKeys ?? ENTRY_EXCLUDE_DEFAULT)];
  }

  private entryOf(path: string, yaml: string | null): string | null {
    const markerKeys = this.options.entryMarkerKeys ?? [];
    if (yaml === null || markerKeys.length === 0) return null;
    const result = entryBlock(yaml, {
      markerKeys,
      excludeKeys: this.entryExcludeKeys(),
      assetKeys: this.options.entryAssetKeys ?? ENTRY_ASSET_DEFAULT,
      asset: (value, line) => this.entryImage(value, path, line),
    });
    for (const warning of result.warnings) {
      this.warnings.push(`Warning: ${warning.message}`);
      this.warningDetails.push({
        message: warning.message,
        link: warning.link,
        file: path,
        line: warning.line,
      });
    }
    return result.block;
  }

  /**
   * US-9.5 | AC-2 to AC-6, AC-9, AC-10, AC-13: the `o2t-details` block of a
   * note brought in by a whole-note embed whose entry rules gave no block, or
   * null; its warnings name the note and the key's line. A note that has
   * entry keys is never a detail note: `entryWritten` is true then, and the
   * only thing reported is that the note has detail keys too (AC-9).
   */
  private detailsOf(
    path: string,
    yaml: string | null,
    entryWritten: boolean,
  ): PendingDetails | null {
    const keys = this.options.detailMarkerKeys ?? [];
    if (yaml === null || keys.length === 0) return null;
    const plan = detailPlan(yaml, {
      keys,
      reportInvalid: (this.options.entryMarkerKeys ?? []).length === 0,
    });
    if (entryWritten) {
      if (plan.first !== null) {
        this.reportOnce(
          'Entry keys and detail keys in one note: only the entry block is written',
          plan.first.key,
          path,
          plan.first.line,
        );
      }
      return null;
    }
    for (const warning of plan.warnings)
      this.reportOnce(warning.message, warning.link, path, warning.line);
    return plan.items === null ? null : {path, items: plan.items};
  }

  /**
   * US-9.1 | AC-3: puts the placeholder of `block` on the line after the
   * note's title heading — the first non-empty line in every title path.
   */
  private placeEntryBlock(
    content: string,
    block: string | PendingDetails,
  ): string {
    const lines = content.split('\n');
    const title = lines.findIndex((line) => line.trim() !== '');
    if (title === -1) return content;
    this.entryBlocks.push(block);
    lines.splice(
      title + 1,
      0,
      `<!-- __ventry__:${this.entryBlocks.length - 1} -->`,
    );
    return lines.join('\n');
  }

  /**
   * US-9.6 | AC-6, AC-9: the encounter blocks of this compile, by placeholder
   * number, with the warnings of their callouts; `text` '' for a callout
   * without rows. The warnings are given only for placeholders that reach
   * the output (a callout outside an embedded section is not reported).
   */
  private encounterBlocks: Array<{text: string; warnings: WarningDetail[]}> =
    [];

  /** US-9.6 | AC-9: reports the warnings of every encounter placeholder in `content`, once each. */
  private reportEncounters(content: string): void {
    if (this.encounterBlocks.length === 0) return;
    const seen = new Set<number>();
    for (const m of content.matchAll(ENCOUNTER_PLACEHOLDER)) {
      const index = Number(m[1]);
      if (seen.has(index)) continue;
      seen.add(index);
      for (const w of this.encounterBlocks[index].warnings)
        this.reportOnce(w.message, w.link, w.file, w.line);
    }
  }

  /**
   * US-9.6 | AC-1 to AC-4, AC-9: replaces each encounter callout of `content`
   * (a note's body, `lineMap` its source lines) by one placeholder line,
   * keeping the header's source line; the block is built now from the
   * callout's rows. A callout without rows is removed and warned. Lookups
   * report nothing (US-8.5); warnings go through `reportOnce`.
   */
  private replaceEncounterCallouts(
    content: string,
    lineMap: number[],
    path: string,
  ): {content: string; lineMap: number[]} {
    const type = encounterType(this.options.encounterCalloutType);
    if (type === '') return {content, lineMap};
    const lines = content.split('\n');
    const callouts = findEncounterCallouts(lines, type, codeLines(content));
    if (callouts.length === 0) return {content, lineMap};
    const outLines: string[] = [];
    const outMap: number[] = [];
    let at = 0;
    for (const callout of callouts) {
      outLines.push(...lines.slice(at, callout.start));
      outMap.push(...lineMap.slice(at, callout.start));
      at = callout.end;
      const header = lineMap[callout.start];
      const warnings: WarningDetail[] = [];
      const {rows, unread} = readEncounterCallout(lines, callout);
      if (unread.length > 0) {
        const where = unread.map((i) => lineMap[i]);
        const word = where.length === 1 ? 'line' : 'lines';
        warnings.push({
          message: `Encounter list: ${where.length} ${word} not read (${word} ${where.join(', ')})`,
          link: '',
          file: path,
          line: header,
        });
      }
      let text = '';
      if (rows.length === 0) {
        warnings.push({
          message: 'Encounter list: no rows',
          link: '',
          file: path,
          line: header,
        });
      } else {
        const built: EncounterRow[] = rows.map(({index, line}) => ({
          ...this.encounterTarget(line.target, path, lineMap[index], warnings),
          count: line.count,
          note: line.note,
        }));
        text = encounterBlockText(callout.title, built);
      }
      this.encounterBlocks.push({text, warnings});
      outLines.push(
        `<!-- __vencounter__:${this.encounterBlocks.length - 1} -->`,
      );
      outMap.push(header);
    }
    outLines.push(...lines.slice(at));
    outMap.push(...lineMap.slice(at));
    return {content: outLines.join('\n'), lineMap: outMap};
  }

  /**
   * US-9.6 | AC-3, AC-4, AC-5: the name and data of one row's target. A link
   * that resolves names its note (file name without folder and `.md`; a
   * section anchor is dropped) and gives that note's entry data without asset
   * keys, or none when it is no entry note; reading does not compile it. A
   * link that does not resolve keeps its target before `|` and `#`, with the
   * warning `Encounter list: no note "<target>"`; plain text is the name.
   */
  private encounterTarget(
    target: EncounterTarget,
    path: string,
    line: number,
    warnings: WarningDetail[],
  ): {name: string; data: Record<string, unknown> | null} {
    if (target.kind === 'plain') return {name: target.text, data: null};
    const raw =
      target.kind === 'wiki'
        ? target.link
        : parseEmbedDestination(target.destination).path;
    const link = raw.replace(/#.*$/, '').trim();
    const resolved = this.resolve(link, path);
    if (resolved.missing || !this.isMarkdownPath(resolved.path)) {
      warnings.push({
        message: `Encounter list: no note "${link}"`,
        link,
        file: path,
        line,
      });
      return {name: link, data: null};
    }
    const name = this.basename(resolved.path).replace(/\.md$/i, '');
    const markerKeys = this.options.entryMarkerKeys ?? [];
    const yaml = this.readNote(resolved.path).yaml;
    if (yaml === null) return {name, data: null}; // empty marker keys: `entryData` gives null
    const result = entryData(yaml, {
      markerKeys,
      excludeKeys: this.entryExcludeKeys(),
      assetKeys: this.options.entryAssetKeys ?? ENTRY_ASSET_DEFAULT,
      asset: () => undefined,
    });
    for (const warning of result.warnings)
      warnings.push({
        message: warning.message,
        link: warning.link,
        file: resolved.path,
        line: warning.line,
      });
    return {name, data: result.data};
  }

  /**
   * US-9.1 | AC-3, AC-11: the last step of a compile — each placeholder
   * becomes its block, and the empty lines after it go, so the body follows
   * the block directly. Nothing reads the output after this.
   */
  private insertEntryBlocks(content: string): string {
    // US-9.6 | AC-6: encounter blocks first; they never sit on an entry placeholder's line.
    const withEncounters =
      this.encounterBlocks.length === 0
        ? content
        : content.replace(
            ENCOUNTER_PLACEHOLDER,
            (_m, index: string, newline: string) => {
              const text = this.encounterBlocks[Number(index)].text;
              return text === '' ? '' : text + newline;
            },
          );
    if (this.entryBlocks.length === 0) return withEncounters;
    return withEncounters.replace(
      ENTRY_PLACEHOLDER,
      (_m, index: string) => `${this.entryBlocks[Number(index)] as string}\n`,
    );
  }

  private isMarkdownPath(path: string): boolean {
    return isMarkdownFilename(this.basename(path));
  }

  private assetTag(sourcePath: string, alt: string): string {
    return this.formatAsset(
      encodeAssetPath(this.assetPath(sourcePath)),
      alt,
      sourcePath,
    );
  }

  /**
   * US-2.1, US-2.2, US-2.5; US-9.2 | AC-3 (SCAR-001): the asset path of a
   * vault file — `assets/<normalised name>`, made unique — registered once
   * for copying; a file met again gets its first path and counts as
   * deduplicated. Returns the path only (not encoded, no Markdown).
   */
  private assetPath(sourcePath: string): string {
    if (this.sourceToAsset.has(sourcePath)) {
      this.stats.assetsDeduplicated += 1;
      return this.sourceToAsset.get(sourcePath)!;
    }

    const base = this.basename(sourcePath);
    const normalizedBase = normalizeAssetFilename(base);
    let unique = normalizedBase;
    if (this.usedAssetNames.has(unique)) {
      const {stem, ext} = splitExtensionForUnique(normalizedBase);
      let i = 1;
      while (this.usedAssetNames.has(`${stem}_${i}${ext}`)) {
        i += 1;
      }
      unique = `${stem}_${i}${ext}`;
    }
    this.usedAssetNames.add(unique);
    const assetRef = `${this.options.assetFolder}/${unique}`;
    this.sourceToAsset.set(sourcePath, assetRef);
    this.stats.assetsCopied += 1;
    return assetRef;
  }

  /**
   * US-9.2 | AC-1 to AC-6: the block value of an image key of `notePath`
   * (its line: `line`), or `undefined` to leave the key out. A list, a web
   * address, a note or a file that is not an image is reported as
   * `Entry image is not a local image (<reason>)`; a missing file as
   * `Missing asset`; an ambiguous name as for body embeds. Otherwise the
   * image is registered like a body embed and written `![credit](assets/x)`,
   * or the bare path without a credit.
   */
  private entryImage(value: unknown, notePath: string, line: number): unknown {
    if (value === null) return value;
    const written = Array.isArray(value)
      ? JSON.stringify(value)
      : String(value);
    const invalid = (reason: string) => {
      this.report(
        `Entry image is not a local image (${reason})`,
        written,
        notePath,
        line,
      );
      return undefined;
    };
    if (Array.isArray(value)) return invalid('list');
    const {path, credit} = imageLink(
      String(value),
      (raw) => parseEmbedDestination(raw).path,
    );
    if (isWebAddress(path)) return invalid('web address');
    const resolved = this.resolve(path, notePath);
    if (resolved.missing) {
      this.stats.missingReferences += 1;
      this.report('Missing asset', path, notePath, line);
      return undefined;
    }
    if (this.isMarkdownPath(resolved.path)) return invalid('note');
    if (!IMAGE_FILE.test(resolved.path)) return invalid('not an image');
    if (resolved.ambiguity !== null)
      this.report(resolved.ambiguity, path, notePath, line);
    const ref = encodeAssetPath(this.assetPath(resolved.path));
    return credit === '' ? ref : `![${credit}](${ref})`;
  }

  private formatAsset(
    assetRef: string,
    alt: string,
    sourcePath: string,
  ): string {
    const lower = sourcePath.toLowerCase();
    if (IMAGE_FILE.test(lower)) {
      return `![${alt}](${assetRef})`;
    }
    if (/\.(mp4|avi|mov|mkv|webm)$/.test(lower)) {
      const mime = lower.endsWith('.mp4') ? 'video/mp4' : 'video/*';
      return `<video controls><source src="${assetRef}" type="${mime}"></video>`;
    }
    if (/\.(mp3|wav|ogg|flac|aac)$/.test(lower)) {
      const mime = lower.endsWith('.mp3') ? 'audio/mp3' : 'audio/*';
      return `<audio controls><source src="${assetRef}" type="${mime}"></audio>`;
    }
    if (lower.endsWith('.pdf')) {
      return `<a href="${assetRef}">Open PDF</a>`;
    }
    return `<a href="${assetRef}">Download ${this.basename(sourcePath)}</a>`;
  }

  private processMarkdown(
    path: string,
    autoHeading: boolean,
    parentDepth = 0,
    lastOriginalHeadingLevelInParent = 0,
    forcedDepth: number | null = null,
    quoted = false,
    site: Place | null = null,
  ): string {
    if (!this.files.has(path)) {
      this.stats.missingReferences += 1;
      this.warnings.push(`Warning: Missing include`);
      return `\n<!-- Warning: Missing include -->\n`;
    }

    if (this.processedStack.includes(path)) {
      return `\n<!-- Circular dependency avoided: ${commentText(this.basename(path))} -->\n`;
    }

    this.processedStack.push(path);
    // US-9.4 | AC-3: how the note appeared — whole, as a section, or quoted.
    if (quoted) this.seenQuoted.add(path);
    else if (autoHeading) this.seenWhole.add(path);
    else if (path !== this.root) this.seenSection.add(path);
    this.stats.filesProcessed += 1;

    const note = this.readNote(path);
    let content = note.body;
    // US-5.2 AC-12; US-8.4 AC-5: the source line of every line of `content`,
    // kept through every step below that changes the number of lines.
    let lineMap = content
      .split('\n')
      .map((_line, index) => index + 1 + note.lines);
    // US-9.6 | AC-2: encounter callouts become their blocks before any link step reads them.
    // A quoted note (US-1.5) is never read for callouts: its lines are quoted, its callouts depth 2.
    if (!quoted)
      ({content, lineMap} = this.replaceEncounterCallouts(
        content,
        lineMap,
        path,
      ));
    try {
      // Basic readability check.
      // eslint-disable-next-line no-control-regex
      if (content.match(/[\x00-\x08]/)) {
        throw new Error('binary');
      }
    } catch {
      this.warnings.push(`Warning: Unreadable file: ${this.basename(path)}`);
      this.processedStack.pop();
      return `\n<!-- Warning: Unreadable file: ${commentText(this.basename(path))} -->\n`;
    }

    const originalFirstIsHeading = startsWithHeading(content);

    // TextMapper rendering.
    if (this.options.enableTextMapper) {
      const fenced = this.processTextMapperFences(content, (code, start) => {
        const alt = mapAlt(code);
        const hash = computeContentHash(code);
        const filename = mapAssetName(hash, this.options.mapFontKey);
        const assetRef = `${this.options.assetFolder}/textmapper/${filename}`;
        // Record the source so compileAsync can pass it to the renderer.
        this.textMapperSources.set(assetRef, code);
        // US-8.4 | AC-6: where the map is written, for the render warnings.
        const fence = {file: path, line: lineMap[start]};
        if (!this.mapPlaces.has(`${path}\n${assetRef}`))
          this.mapPlaces.set(`${path}\n${assetRef}`, fence);
        if (!this.mapPlaces.has(assetRef)) this.mapPlaces.set(assetRef, fence);
        // US-4.10 | AC-2: one warning per block occurrence and unknown word.
        const directives = parseMapDirectives(code);
        for (const word of directives.unknown) {
          const message = `Map directive "${word}" is unknown and was ignored`;
          this.warnings.push(`Warning: ${message}`);
          this.warningDetails.push({message, link: word, ...fence});
        }
        // US-4.11 | AC-3, AC-4: a caption Obsidian2Typst would cut, a caption given twice.
        const [caption, repeated] = directives.captions;
        if (caption?.includes('|')) {
          this.report(
            'Map caption contains "|"; Obsidian2Typst ends the caption there',
            caption,
            fence.file,
            fence.line,
          );
        }
        if (repeated !== undefined) {
          this.report(
            'Map caption is given more than once; the first is used',
            repeated,
            fence.file,
            fence.line,
          );
        }
        return `![${alt}](${assetRef})`;
      });
      content = fenced.text;
      lineMap = fenced.from.map((index) => lineMap[index]);
    } else {
      // Keep the raw fence but add a warning comment so readers know rendering is disabled.
      const fenced = this.processTextMapperFences(content, (code) => {
        return `\`\`\`text-mapper\n${code}\n\`\`\`\n<!-- Warning: TextMapper rendering is disabled -->`;
      });
      content = fenced.text;
      lineMap = fenced.from.map((index) => lineMap[index]);
    }

    // US-5.1 | AC-F: remove Obsidian control command fences, every form.
    ({content, lineMap} = removeControlBlocks(content, lineMap));

    // Remove SerializedQuery comment delimiters while preserving their listed
    // embeds for expansion.
    // Remove Dataview Serializer command markers.
    ({content, lineMap} = replaceKeepingLines(
      content,
      lineMap,
      /<!--\s*QueryToSerialize:[\s\S]*?-->/g,
    ));

    // Remove SerializedQuery and Dataview Serializer markers while keeping
    // their nested list entries available for ToC expansion.
    ({content, lineMap} = replaceKeepingLines(
      content,
      lineMap,
      /<!--\s*QueryToSerialize:[\s\S]*?-->/g,
    ));
    ({content, lineMap} = replaceKeepingLines(
      content,
      lineMap,
      /<!--\s*SerializedQuery:[\s\S]*?-->/g,
    ));

    let inSerializedQuery = false;
    // US-1.4 | AC-2: a marker shown inside code stays.
    const serializerCode = codeRanges(content);
    let lineStart = 0;
    content = content
      .split('\n')
      .map((line) => {
        const keyword = line.search(/SerializedQuery|QueryToSerialize/i);
        const at = lineStart;
        lineStart += line.length + 1;
        if (keyword !== -1 && inRanges(serializerCode, at + keyword))
          return line;
        if (keyword !== -1) {
          inSerializedQuery = true;
          if (line.includes('-->')) {
            inSerializedQuery = false;
          }
          return '';
        }
        if (inSerializedQuery && line.trim() === '-->') {
          inSerializedQuery = false;
          return '';
        }
        return line;
      })
      .join('\n');

    // Expand simple ToC lists into embeds.
    // First, collect all files that are already explicitly embedded (via ![[...]] or ![alt](file.md))
    // so we can skip bare [[link]] list items that would otherwise duplicate an embed.
    const explicitEmbeds = new Set<string>();
    // Pre-scan: collect explicitly-embedded paths; resolve reports nothing (US-8.5 AC-1).
    // US-1.4 | AC-4: an embed inside code is not an embed.
    const scanCode = codeRanges(content);
    // US-1.5 | AC-8: a quoted embed does not count as "already embedded".
    const scanned = content
      .split('\n')
      .map((line) =>
        this.quotedNoteEmbed(line, path) === null
          ? line
          : ' '.repeat(line.length),
      )
      .join('\n');
    scanned.replace(
      /!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g,
      (_, link: string, offset: number) => {
        if (inRanges(scanCode, offset)) return '';
        const r = this.resolve(link.trim(), path);
        if (!r.missing) explicitEmbeds.add(r.path);
        return '';
      },
    );
    scanned.replace(
      /!\[([^\]]*)\]\(([^)]+)\)/g,
      (_: string, _alt: string, rawPath: string, offset: number) => {
        if (inRanges(scanCode, offset)) return '';
        const r = this.resolve(parseEmbedDestination(rawPath).path, path);
        if (!r.missing && this.isMarkdownPath(r.path))
          explicitEmbeds.add(r.path);
        return '';
      },
    );

    // US-1.4 | AC-1: which lines are block code is read from the note as
    // written, before ToC items lose their bullets (`    - [[A]]` → `    ![[A]]`).
    const blockCode = codeLines(content);
    // US-1.5 | AC-7: in a quote, link lists stay lists.
    content = this.expandTocLists(content, path, explicitEmbeds, !quoted);
    let blockCodeShift = 0;

    // ── Heading normalisation (applied before embed expansion) ──────────────────────
    // When normaliseHeadings is on, compute this file's depth and rewrite its
    // own headings before expanding embeds, so only this file's headings are
    // touched, not the already-normalised embedded content.
    const normalise = this.options.normaliseHeadings === true;
    let effectiveDepth = 0;
    let titleInjected = false; // the first heading line of `content` is this file's title

    if (quoted && autoHeading) {
      // US-1.5 | AC-6: a pass-through wrapper adds no quote title.
      const passThrough = this.matchPassThrough(content, path, lineMap);
      if (passThrough !== null) {
        const expanded =
          passThrough.anchor === null
            ? this.processMarkdown(passThrough.target, true, 0, 0, null, true)
            : this.quotedSection(
                passThrough.target,
                passThrough.anchor,
                passThrough.rawPath,
                path,
                passThrough.line,
              );
        this.processedStack.pop();
        return this.wrapWithSentinel(expanded, path);
      }
    }

    if (normalise && autoHeading && !quoted) {
      const base = this.basename(path);
      // US-8.4 | AC-6: where this note is embedded; its title is reported there.
      const embeddedAt = site ?? {file: path, line: lineMap[0]};
      const depth =
        forcedDepth ??
        this.fileDepth(
          base,
          parentDepth,
          lastOriginalHeadingLevelInParent,
          embeddedAt,
        );

      // US-6.5: a wrapper around one embed adds no heading of its own.
      const passThrough = this.matchPassThrough(content, path, lineMap);
      if (passThrough !== null) {
        if (passThrough.ambiguity !== null) {
          // US-8.5 | AC-3: the wrapper's only embed, on its first non-empty line.
          this.report(
            passThrough.ambiguity,
            passThrough.rawPath,
            path,
            passThrough.line,
          );
        }
        const expanded = this.expandPassThrough(passThrough, path, depth);
        this.processedStack.pop();
        return this.wrapWithSentinel(expanded, path);
      }

      const {
        content: normContent,
        clamped,
        title,
      } = this.applyHeadingNormalisation(content, depth, path);
      const clampedAt =
        clamped === 'title'
          ? embeddedAt
          : clamped === null
            ? null
            : {file: path, line: lineMap[clamped]};
      // An injected (not replacing) title adds lines above the source text.
      const added = normContent.split('\n').length - content.split('\n').length;
      if (added > 0)
        lineMap = [...Array<number>(added).fill(lineMap[0]), ...lineMap];
      if (added > 0) blockCodeShift = added;
      content = normContent;
      this.headingMap.set(path, title);
      effectiveDepth = Math.min(6, depth);
      titleInjected = true;
      if (clampedAt !== null) {
        const message = `Heading depth clamped to h6 in ${base}`;
        this.warnings.push(`Warning: ${message}`);
        this.warningDetails.push({message, link: base, ...clampedAt});
      }
    }

    // Expand embeds line by line, so each embed sees the last ORIGINAL heading
    // above its own line (US-6.3 AC-4, US-6.4 AC-10). Headings arriving from
    // embeds never update the tracker because they are inserted, not scanned;
    // the file's own title is skipped.
    // US-1.4 | AC-6: a block the note leaves open is closed at its end.
    const unclosed = unclosedFence(content.split('\n'));
    if (unclosed !== null) {
      this.reportOnce(
        'Code block not closed; closed at the end of the note',
        unclosed.fence,
        path,
        lineMap[unclosed.line],
      );
    }
    {
      let lastOriginal = 0;
      let skipTitle = titleInjected;
      const contentLines = content.split('\n');
      const inCode = codeBlockMask(contentLines);
      // US-1.4 | AC-2: nothing inside code is marked or embedded.
      const inline = inlineCodeRanges(content);
      let lineStart = 0;
      content = contentLines
        .map((line, index) => {
          const at = lineStart;
          lineStart += line.length + 1;
          if (blockCode[index - blockCodeShift] === true) return line;
          // KD-3: a line inside a code block is never a heading.
          const heading = inCode[index] ? null : matchHeading(line);
          if (heading) {
            if (skipTitle) skipTitle = false;
            else lastOriginal = heading.level;
          }
          const context: EmbedContext = {
            depth: effectiveDepth,
            lastOriginal,
            line: lineMap[index],
            quoted,
            inSentence: holdsSentence(line),
          };
          // US-8.4 | AC-5: links carry their note and source line to link conversion.
          const expand = (text: string, embedContext = context) => {
            const marked = this.markLinks(text, path, lineMap[index]);
            const withWiki = this.processWikiEmbeds(marked, path, embedContext);
            return this.processMarkdownEmbeds(withWiki, path, embedContext);
          };
          // US-1.5 | AC-1: a quoted embed becomes one quote of the whole note.
          const quotedEmbed = this.quotedNoteEmbed(line, path);
          if (
            quotedEmbed !== null &&
            !inline.some(([start, end]) => start < at + line.length && end > at)
          ) {
            return this.quoteLines(
              expand(quotedEmbed.embed, {...context, quoted: true}),
              quotedEmbed.prefix,
            );
          }
          let out = '';
          let from = 0;
          for (const [start, end] of inline) {
            if (end <= at || start >= at + line.length) continue;
            const codeFrom = Math.max(start, at) - at;
            const codeTo = Math.min(end, at + line.length) - at;
            out +=
              expand(line.slice(from, codeFrom)) + line.slice(codeFrom, codeTo);
            from = codeTo;
          }
          return out + expand(line.slice(from));
        })
        .join('\n');
    }

    if (quoted) {
      // US-1.5 | AC-3, AC-8: a quote title, and no place in the book for links.
      if (autoHeading) {
        const title = titleFromBasename(this.basename(path)).replace(
          /[*_]/g,
          '\\$&',
        );
        content = `**${title}**\n\n${content.replace(/^(?:[ \t]*\n)+/, '')}`;
      }
    } else if (autoHeading && !normalise) {
      // US-6.1: one filename heading per embedded file when normalisation is off.
      const base = this.basename(path);
      const title = titleFromBasename(base);
      const heading = `${'#'.repeat(headingLevel(base))} ${title}`;
      this.headingMap.set(path, title);
      let body = content;
      if (originalFirstIsHeading) {
        body = stripLeadingHeading(body);
      }
      // US-1.4 | AC-2: only empty lines are trimmed, so indented code keeps its spaces.
      content = `${heading}\n\n${body.replace(/^(?:[ \t]*\n)+/, '').trimEnd()}\n`;
    } else if (!this.headingMap.has(path)) {
      this.headingMap.set(path, titleFromBasename(this.basename(path)));
    }

    // US-9.1 | AC-2, AC-3: a whole-note embed of an entry note keeps its
    // properties as a block under its title. Placed last, so every rule above
    // read the note without it (SCAR-034); quoted notes never get one.
    if (autoHeading && !quoted) {
      const block = this.entryOf(path, note.yaml);
      if (block !== null) {
        content = this.placeEntryBlock(content, block);
        this.compiledEntries.add(path);
      }
      // US-9.5 | AC-2, AC-9: a detail block only where no entry block was written.
      const details = this.detailsOf(path, note.yaml, block !== null);
      if (details !== null) content = this.placeEntryBlock(content, details);
    }

    if (unclosed !== null) {
      content = `${content.replace(/\n+$/, '')}\n${unclosed.fence}\n`;
    }

    // US-9.8 AC-1, AC-2: the note's `typst-break` key becomes an `o2t-break`
    // block at the very top of its content — before any heading, injected or
    // not, so the reader (Obsidian2Typst US-051) attaches it to the next
    // heading. Every occurrence of the note carries it (AC-3); an invalid
    // value warns at the note's first line and is not carried.
    // US-9.9 AC-1, AC-2, AC-4: the `typst-keep` key becomes an `o2t-keep`
    // block after the `o2t-break` block, before the note's heading (its
    // reader, Obsidian2Typst US-053, keeps the next heading's section). Only
    // where this content is the note's place: a whole note (its heading is
    // injected) or the starting note; section sites add it with
    // `prefixBlocks`, quoted notes never get it (AC-3, owner V3). A starting
    // note not beginning with a heading warns at its first line (AC-4).
    const breakKey = readBreakKey(note.yaml, this.basename(path));
    if (breakKey.warning !== undefined) {
      this.report(breakKey.warning, '', path, note.lines + 1);
    }
    const keepKey = readKeepKey(note.yaml, this.basename(path));
    let keep = false;
    if (keepKey.warning !== undefined) {
      this.report(keepKey.warning, '', path, note.lines + 1);
    } else if (keepKey.keep === true && !quoted) {
      if (autoHeading) keep = true;
      else if (path === this.root) {
        if (firstLineIsHeading(content)) keep = true;
        else {
          this.report(
            STRINGS.reasons.keepNoHeading(this.basename(path)),
            '',
            path,
            note.lines + 1,
          );
        }
      }
    }
    const prefix =
      (breakKey.rule === undefined ? '' : `${breakBlock(breakKey.rule)}\n\n`) +
      (keep ? `${keepBlock()}\n\n` : '');
    if (prefix !== '') {
      content = `${prefix}${content.replace(/^(?:[ \t]*\n)+/, '')}`;
    }

    this.processedStack.pop();
    // Wrap with provenance sentinel so post-assembly passes can attribute
    // warnings to the correct vault file (stripped from the final output).
    return this.wrapWithSentinel(content, path);
  }

  /**
   * US-1.3 | Definitions: classifies one list-item line.
   *
   * - `embed`: `![[t]]` / `![alt](t)`; `text` is the embed without bullet
   *   (a wiki alias is dropped, as before 2026-10-27).
   * - `link`: `[[t]]`, `[[t|alias]]` or `[x](t)` whose target is a note;
   *   `text` is the link, which becomes an embed with a leading `!`.
   * - `other`: anything else (text, several links, websites, missing notes,
   *   non-note files).
   * `note` is true when the target resolves to a markdown note.
   */
  private classifyTocItem(
    line: string,
    currentFile: string,
  ): {
    kind: 'embed' | 'link' | 'other';
    indent: string;
    text: string;
    target: string;
    note: boolean;
    line: string;
    file: boolean;
  } {
    const match = line.match(/^(\s*)(?:[-*]|\d+\.)\s+(.*)$/)!;
    const indent = match[1];
    const rest = match[2].trim();
    const isNote = (raw: string) => {
      const r = this.resolve(raw, currentFile);
      const note = !r.missing && this.isMarkdownPath(r.path);
      // US-1.3 | AC-2: a file that is not a note — on the web, or with an
      // extension other than `.md` — keeps its list item.
      const local = raw.split('#')[0].trim();
      const file =
        !note &&
        (isWebAddress(local) ||
          (/\.[A-Za-z0-9]+$/.test(local) && !this.isMarkdownPath(local)));
      return {note, target: r.path, file};
    };
    const embedWiki = rest.match(/^!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/);
    if (embedWiki) {
      return {
        kind: 'embed',
        indent,
        text: `![[${embedWiki[1]}]]`,
        line,
        ...isNote(embedWiki[1].trim()),
      };
    }
    const embedMd = rest.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (embedMd) {
      return {
        kind: 'embed',
        indent,
        text: `![${embedMd[1]}](${embedMd[2]})`,
        line,
        ...isNote(parseEmbedDestination(embedMd[2]).path),
      };
    }
    const wiki = rest.match(/^\[\[([^\]]+)\]\]$/);
    if (wiki) {
      const probe = isNote(wiki[1].split('|')[0].trim());
      return {
        kind: probe.note ? 'link' : 'other',
        indent,
        text: `[[${wiki[1]}]]`,
        line,
        ...probe,
      };
    }
    const md = rest.match(/^\[([^\]]*)\]\(([^)]+)\)$/);
    if (md && !/^(?:https?:|mailto:|#)/i.test(md[2].trim())) {
      const probe = isNote(md[2].trim());
      return {
        kind: probe.note ? 'link' : 'other',
        indent,
        text: `[${md[1]}](${md[2]})`,
        line,
        ...probe,
      };
    }
    return {
      kind: 'other',
      indent,
      text: rest,
      target: '',
      note: false,
      line,
      file: false,
    };
  }

  /**
   * US-1.3 | AC-1 to AC-5: turns ToC lists into embeds.
   *
   * A list is a run of consecutive list-item lines. When every item is an
   * embed of a note or a link to a note (either syntax), each link item
   * becomes an embed in place, keeping its indentation and dropping the
   * bullet — unless this file already embeds that note explicitly (AC-5).
   * Otherwise link items stay as written. Embed items of notes lose their
   * bullet in any list; an item that embeds a file that is not a note stays as
   * written (US-1.3 AC-2, decided 2026-10-31). With `links` false (a quoted
   * note, US-1.5 AC-7) link items always stay as written.
   */
  private expandTocLists(
    content: string,
    currentFile: string,
    explicitEmbeds: Set<string>,
    links = true,
  ): string {
    const ITEM = /^\s*(?:[-*]|\d+\.)\s+/;
    const lines = content.split('\n');
    // US-1.4 | AC-2: a line that is code is never a list item.
    const code = codeRanges(content);
    const starts: number[] = [];
    let at = 0;
    for (const line of lines) {
      starts.push(at);
      at += line.length + 1;
    }
    const isItem = (i: number) =>
      ITEM.test(lines[i]) && !inRanges(code, starts[i] + lines[i].search(/\S/));
    const out: string[] = [];
    let i = 0;
    while (i < lines.length) {
      if (!isItem(i)) {
        out.push(lines[i]);
        i += 1;
        continue;
      }
      const run: string[] = [];
      while (i < lines.length && isItem(i)) run.push(lines[i++]);
      const items = run.map((line) => this.classifyTocItem(line, currentFile));
      const isToc = items.every((item) => item.kind !== 'other' && item.note);
      for (const item of items) {
        if (item.kind === 'embed' && item.file) {
          out.push(item.line);
        } else if (item.kind === 'embed') {
          out.push(`${item.indent}${item.text}`);
        } else if (
          item.kind === 'link' &&
          links &&
          isToc &&
          !explicitEmbeds.has(item.target)
        ) {
          out.push(`${item.indent}!${item.text}`);
        } else {
          out.push(item.line);
        }
      }
    }
    return out.join('\n');
  }

  // ── Provenance sentinel helpers ─────────────────────────────────────────────
  // A begin/end sentinel pair is injected around each vault file's content block
  // so post-assembly passes (convertLinks, sanitizeOutput) can attribute warnings
  // to the note the text came from (US-8.4 AC-5, AC-6).
  // Sentinels are stripped from the final CompileResult.content.

  private static readonly SB = '<!-- __vs__:'; // sentinel begin prefix
  private static readonly SE = '<!-- __ve__:'; // sentinel end   prefix
  private static readonly SS = ' -->'; // sentinel suffix

  private wrapWithSentinel(content: string, path: string): string {
    const b = InMemoryVaultCompiler.SB + path + InMemoryVaultCompiler.SS;
    const e = InMemoryVaultCompiler.SE + path + InMemoryVaultCompiler.SS;
    return `${b}\n${content}\n${e}`;
  }

  /**
   * US-8.4 | AC-5, AC-6: the note and source line of the link at `offset` of
   * the assembled `content`, read from the location marker right before it
   * (`markLinks`). Without a marker, the note whose part holds the offset
   * (`noteAt`, else the starting note) and the line counted inside that part.
   */
  private findSourceLocation(content: string, offset: number): Place {
    // US-8.4 | AC-5: a link carries its location in the marker right before it.
    // The note part may not run past a ` -->`, so only the last marker on the
    // line is read, not the first one up to the last's end (#98).
    const marked = content
      .slice(Math.max(0, offset - 1024), offset)
      .match(/<!-- __vl__:(\d+):((?:(?! -->).)*) -->$/);
    if (marked) {
      return {file: marked[2], line: Number(marked[1])};
    }
    const file = this.noteAt(content, offset) ?? this.root;
    const beginTag =
      InMemoryVaultCompiler.SB + file + InMemoryVaultCompiler.SS + '\n';
    const begin = content.lastIndexOf(beginTag, offset);
    const from = begin === -1 ? 0 : begin + beginTag.length;
    return {file, line: content.slice(from, offset).split('\n').length};
  }

  /**
   * US-8.4 | AC-6: the note whose part of the assembled `content` (between
   * its provenance sentinels) holds `offset` — the innermost one — or null
   * outside every part.
   */
  private noteAt(content: string, offset: number): string | null {
    const stack: string[] = [];
    for (const m of content
      .slice(0, offset)
      .matchAll(/<!-- __v([se])__:(.*?) -->/g)) {
      if (m[1] === 's') {
        stack.push(m[2]);
      } else {
        const top = stack.lastIndexOf(m[2]);
        if (top !== -1) stack.splice(top, 1);
      }
    }
    return stack[stack.length - 1] ?? null;
  }

  /** Strip all provenance sentinel comments from assembled content. */
  private stripSentinels(content: string): string {
    return content
      .replace(/<!-- __vs__:.*? -->\n?/g, '')
      .replace(/\n?<!-- __ve__:.*? -->/g, '')
      .replace(LINE_MARKER, '');
  }

  /**
   * US-8.4 | AC-5: puts a location marker (`<!-- __vl__:<line>:<note> -->`)
   * in front of every link that `convertLinks` or `sanitizeOutput` will read
   * — wiki links, markdown links and `<a href` (US-8.4 AC-6), not embeds — so
   * its warnings name the note and source line however the document is
   * assembled. `stripSentinels` removes them.
   */
  private markLinks(line: string, path: string, sourceLine: number): string {
    const marker = `<!-- __vl__:${sourceLine}:${path} -->`;
    const mark = (text: string) =>
      text.replace(
        /(?<!!)(?:\[\[[^\]|]+(?:\|[^\]]*)?\]\]|\[[^\]]*\]\([^)]+\))|<a\s+href="/g,
        (link) => marker + link,
      );
    // Embeds are left whole: their targets are read by the embed passes.
    const EMBED = /!\[\[[^\]|]+(?:\|[^\]]*)?\]\]|!\[[^\]]*\]\([^)]+\)/g;
    let out = '';
    let last = 0;
    for (const embed of line.matchAll(EMBED)) {
      out += mark(line.slice(last, embed.index)) + embed[0];
      last = (embed.index ?? 0) + embed[0].length;
    }
    return out + mark(line.slice(last));
  }

  /**
   * Process text-mapper fenced code blocks line by line.
   * Handles CRLF endings, empty blocks, and blocks nested inside other fences.
   * Calls `onBlock(code)` for each block and replaces the whole fence with the result.
   * US-8.4 | AC-5: `from` gives, for each output line, the input line (0-based)
   * it comes from; every line of a replaced block comes from its opening line.
   */
  private processTextMapperFences(
    content: string,
    onBlock: (code: string, start: number) => string,
  ): {text: string; from: number[]} {
    const rawLines = content.split('\n');
    const result: string[] = [];
    const from: number[] = [];
    let blockStart = 0;
    const push = (text: string, index: number) => {
      result.push(text);
      for (let k = text.split('\n').length; k > 0; k--) from.push(index);
    };
    let outerFenceLen = 0; // >0 means we are inside a non-text-mapper fence
    let outerFenceChar = '';
    let inTm = false;
    let tmLines: string[] = [];

    for (const [index, rawLine] of rawLines.entries()) {
      const line = rawLine.replace(/\r$/, ''); // strip CRLF \r

      if (inTm) {
        const closeMatch = line.match(/^(`{3,})\s*$/);
        if (closeMatch && closeMatch[1].length === 3) {
          inTm = false;
          push(onBlock(tmLines.join('\n'), blockStart), blockStart);
          tmLines = [];
        } else {
          tmLines.push(line);
        }
        continue;
      }

      if (outerFenceLen > 0) {
        // Inside a non-text-mapper fence — watch for its closing line
        const closeMatch = line.match(/^(`{3,}|~{3,})\s*$/);
        if (closeMatch) {
          const ch = closeMatch[1][0];
          const len = closeMatch[1].length;
          if (ch === outerFenceChar && len >= outerFenceLen) {
            outerFenceLen = 0;
            outerFenceChar = '';
          }
        }
        push(rawLine, index);
        continue;
      }

      // Not inside any fence — check for a new one
      const fenceMatch = line.match(/^(`{3,}|~{3,})(\S*)/);
      if (fenceMatch) {
        const backticks = fenceMatch[1];
        const lang = fenceMatch[2];
        if (
          backticks[0] === '`' &&
          backticks.length === 3 &&
          lang === 'text-mapper'
        ) {
          // Start of a text-mapper block — consume the opening line
          inTm = true;
          tmLines = [];
          blockStart = index;
        } else {
          // Start of a non-text-mapper outer fence
          outerFenceLen = backticks.length;
          outerFenceChar = backticks[0];
          push(rawLine, index);
        }
        continue;
      }

      push(rawLine, index);
    }

    // Unclosed text-mapper fence at EOF — pass through unchanged
    if (inTm) {
      push('```text-mapper', blockStart);
      tmLines.forEach((tmLine, k) => push(tmLine, blockStart + 1 + k));
    }

    return {text: result.join('\n'), from};
  }

  /**
   * Parse the numeric prefix depth from a filename.
   * e.g. "1.3.2 Magic.md" → 3, "01.03 Rules.md" → 2, "Overview.md" → null.
   * Leading zeros are accepted (01 counts as one segment).
   */
  private parsePrefixDepth(filename: string): number | null {
    const base = this.basename(filename);
    const noExt = base.replace(/\.[^.]+$/, '');
    const prefixMatch = noExt.match(/^(\d+(?:\.\d+)*)(?:\s|$)/);
    if (!prefixMatch) return null;
    const segments = prefixMatch[1].split('.');
    return segments.length > 0 ? segments.length : null;
  }

  /**
   * US-6.3 | AC-3, AC-4, AC-9: the depth of an embedded file.
   *
   * A prefixed file is placed at its prefix depth, but never shallower than
   * `parentDepth + 1` (floor clamp, recorded as a warning). An unprefixed file
   * goes one level below the last original heading above the embed, or one
   * below the embedding file when there is none (OD-2).
   */
  private fileDepth(
    base: string,
    parentDepth: number,
    lastOriginal: number,
    embeddedAt: Place,
  ): number {
    const prefixDepth = this.parsePrefixDepth(base);
    if (prefixDepth === null) {
      return lastOriginal > 0 ? lastOriginal + 1 : parentDepth + 1;
    }
    if (prefixDepth < parentDepth + 1) {
      const clampedTo = parentDepth + 1;
      const message = `Heading depth clamped: ${base} prefix depth ${prefixDepth} < parent depth ${parentDepth + 1}, clamped to ${clampedTo}`;
      this.warnings.push(`Warning: ${message}`);
      this.warningDetails.push({message, link: base, ...embeddedAt});
      return clampedTo;
    }
    return prefixDepth;
  }

  /**
   * US-6.3 | AC-6, US-6.4 | AC-1 to AC-7: rewrite a file's own headings for `depth`.
   *
   * - Heading-first file: its first heading is replaced by the file's title at
   *   `depth` (OD-1); every other heading shifts by `depth − level of the
   *   replaced heading`.
   * - Preamble or headingless file: the title is put before the content at
   *   `depth`; internal headings shift so the first one lands at `depth + 1`.
   * Levels are clamped to h1–h6. `clamped` names what went past h6 first
   * (US-8.4 AC-6): `'title'` when the title did, else the index in `content`
   * of the first own heading that did, else null.
   * The title comes from `titleFromBasename` (US-6.4 title rule).
   */
  private applyHeadingNormalisation(
    content: string,
    depth: number,
    filePath: string,
  ): {content: string; clamped: 'title' | number | null; title: string} {
    const lines = content.split('\n');
    const inCode = codeBlockMask(lines);
    const title = titleFromBasename(this.basename(filePath));
    let clamped: 'title' | number | null = depth > 6 ? 'title' : null;
    const titleHeading =
      '#'.repeat(Math.min(6, Math.max(1, depth))) + ' ' + title;
    // KD-3: lines inside code blocks are never headings and never shifted.
    const headingAt = (i: number) =>
      inCode[i] ? null : matchHeading(lines[i]);
    const shiftLine = (i: number, shift: number): string => {
      const h = headingAt(i);
      if (!h) return lines[i];
      const raw = h.level + shift;
      if (raw > 6 && clamped === null) clamped = i;
      return '#'.repeat(Math.min(6, Math.max(1, raw))) + h.rest;
    };

    const firstNonEmpty = lines.findIndex((l) => l.trim() !== '');
    const firstHeading = lines.findIndex((_, i) => headingAt(i) !== null);

    if (firstHeading !== -1 && firstHeading === firstNonEmpty) {
      // Heading-first: the title takes the first heading's place.
      const shift = depth - headingAt(firstHeading)!.level;
      const newLines = lines.map((_, i) =>
        i === firstHeading ? titleHeading : shiftLine(i, shift),
      );
      return {content: newLines.join('\n'), clamped, title};
    }

    if (firstHeading === -1) {
      // Headingless: prepend the title only.
      return {content: titleHeading + '\n' + content, clamped, title};
    }

    // Preamble with internal headings: first internal heading → depth + 1.
    const shift = depth + 1 - headingAt(firstHeading)!.level;
    return {
      content:
        titleHeading +
        '\n' +
        lines.map((_, i) => shiftLine(i, shift)).join('\n'),
      clamped,
      title,
    };
  }

  /**
   * US-6.3 | AC-7, US-6.5 | AC-6: move a section so its shallowest heading
   * lands at `depth`, up or down (OD-3); the other headings keep their
   * distance to it. Levels are clamped to h1–h6, and going past h6 records a
   * warning naming `label`, at `embeddedAt` — the embed whose place sets the
   * depth (US-8.4 AC-6). Heading text is never changed.
   */
  private shiftSectionTo(
    section: string,
    depth: number,
    label: string,
    embeddedAt: Place,
  ): string {
    const lines = section.split('\n');
    const inCode = codeBlockMask(lines);
    // KD-3: lines inside code blocks are never headings and never shifted.
    const headings = lines.map((l, i) => (inCode[i] ? null : matchHeading(l)));
    const levels = headings.filter((h) => h !== null).map((h) => h!.level);
    if (levels.length === 0) return section;

    const shift = depth - Math.min(...levels);
    let clamped = false;
    const shifted = lines
      .map((line, i) => {
        const h = headings[i];
        if (!h) return line;
        const raw = h.level + shift;
        if (raw > 6) clamped = true;
        return '#'.repeat(Math.min(6, Math.max(1, raw))) + h.rest;
      })
      .join('\n');
    if (clamped) {
      const message = `Heading depth clamped to h6 in ${label}`;
      this.warnings.push(`Warning: ${message}`);
      this.warningDetails.push({message, link: label, ...embeddedAt});
    }
    return shifted;
  }

  /**
   * US-1.5 | Definitions: the quote prefix and the embed of a quoted embed —
   * a line that is a quote prefix followed by exactly one embed of a note (a
   * missing target counts when it names no other kind of file) — or null.
   * Resolving reports nothing (US-8.5 AC-1).
   */
  private quotedNoteEmbed(
    line: string,
    currentFile: string,
  ): {prefix: string; embed: string} | null {
    const quote = splitQuote(line);
    if (quote.depth === 0) return null;
    const match = quote.body.match(SOLE_EMBED);
    if (match === null) return null;
    const embed = match[1];
    const wiki = embed.match(/^!\[\[([^\]|]+)/);
    const raw = (
      wiki
        ? wiki[1]
        : parseEmbedDestination(embed.slice(embed.indexOf('](') + 2, -1)).path
    ).trim();
    if (isWebAddress(raw)) return null;
    const resolved = this.resolve(raw, currentFile);
    const note = resolved.missing
      ? !/\.[A-Za-z0-9]+$/.test(raw.split('#')[0].trim()) ||
        this.isMarkdownPath(raw.split('#')[0].trim())
      : this.isMarkdownPath(resolved.path);
    return note ? {prefix: quote.prefix, embed} : null;
  }

  /**
   * US-1.5 | AC-1, AC-11: writes `text` (a quoted note, with its provenance
   * lines) into one quote with `prefix`. Runs of empty lines become one empty
   * quote line (`prefix` without trailing spaces), and none stands at the
   * start or end. Provenance lines are kept as they are, without the prefix
   * (AC-10).
   */
  private quoteLines(text: string, prefix: string): string {
    const kept: string[] = [];
    let started = false;
    let lastEmpty = false;
    for (const line of text.split('\n')) {
      if (isSentinelLine(line)) {
        kept.push(line);
        continue;
      }
      const empty = line.trim() === '';
      if (empty && (!started || lastEmpty)) continue;
      kept.push(line);
      started = true;
      lastEmpty = empty;
    }
    let end = kept.length;
    while (
      end > 0 &&
      (isSentinelLine(kept[end - 1]) || kept[end - 1].trim() === '')
    )
      end--;
    const tail = kept.slice(end).filter(isSentinelLine);
    const empty = prefix.replace(/[ \t]+$/, '');
    return [...kept.slice(0, end), ...tail]
      .map((line) =>
        isSentinelLine(line)
          ? line
          : line.trim() === ''
            ? empty
            : prefix + line,
      )
      .join('\n');
  }

  /**
   * US-1.6 | AC-1 to AC-5: the text a note embedded in a sentence puts into
   * it, or null when the note — or its section `anchor` — is not one
   * paragraph as stored (`isOneParagraph`; the caller then reports and
   * embeds it as a block, AC-6). The decision is read before anything is
   * processed, so the note is processed once either way. It is processed in
   * quote mode without a title (no normalising, no place in the book, no
   * entry block — AC-5, US-1.5 AC-8); its heading lines, provenance lines and
   * empty lines are dropped and the rest joined by single spaces, each line
   * trimmed. A missing section gives the US-1.2 comment.
   */
  private sentenceText(
    target: string,
    anchor: string | null,
    currentFile: string,
    line: number,
  ): string | null {
    const body = this.readNote(target).body;
    const asWritten =
      anchor === null ? body : this.extractSection(body, anchor, true);
    if (asWritten !== null && !isOneParagraph(asWritten)) return null;
    let text = this.processMarkdown(target, false, 0, 0, null, true);
    if (anchor !== null) {
      const section = this.extractSection(text, anchor, true);
      if (section === null)
        return this.missingSection(target, anchor, currentFile, line).trim();
      text = section;
    }
    return text
      .split('\n')
      .filter(
        (l) =>
          !isSentinelLine(l) && l.trim() !== '' && matchHeading(l) === null,
      )
      .map((l) => l.trim())
      .join(' ');
  }

  /**
   * US-1.5 | AC-3 to AC-6: a note embedded in a quote — the whole note with
   * its quote title, or the named section without one — in quote mode, so
   * nothing in it is normalised or registered as a place in the book.
   */
  private quotedNote(
    path: string,
    anchor: string | null,
    rawLink: string,
    currentFile: string,
    line: number,
  ): string {
    if (anchor === null)
      return this.processMarkdown(path, true, 0, 0, null, true);
    return this.quotedSection(path, anchor, rawLink, currentFile, line);
  }

  /**
   * US-1.5 | AC-5: the section `anchor` of note `path` as written, for a
   * quote; a missing heading gives the US-1.2 warning comment.
   */
  private quotedSection(
    path: string,
    anchor: string,
    rawLink: string,
    currentFile: string,
    line: number,
  ): string {
    const processed = this.processMarkdown(path, false, 0, 0, null, true);
    const section = this.extractSection(processed, anchor, true);
    if (section === null)
      return this.missingSection(path, anchor, currentFile, line);
    // US-9.8 AC-2: a quoted section carries the note's `o2t-break` block too;
    // US-9.9 AC-3: no `o2t-keep` block in a quote (owner V3, 2026-12-08).
    return `\n${this.wrapWithSentinel(this.prefixBlocks(path, false) + section, path)}\n`;
  }

  /**
   * US-9.8 AC-2, US-9.9 AC-2: the note's prefix blocks — `o2t-break`, blank
   * line, `o2t-keep` (when `keep` and the note says `typst-keep: true`),
   * blank line — for places where `processMarkdown`'s own blocks were sliced
   * away with a section (the section starts with its heading); empty when
   * the note has no valid key (its warning was reported by processMarkdown).
   * The one writer of the order at the section sites (SCAR-017).
   */
  private prefixBlocks(path: string, keep: boolean): string {
    const note = this.readNote(path);
    const name = this.basename(path);
    const key = readBreakKey(note.yaml, name);
    const brk = key.rule === undefined ? '' : `${breakBlock(key.rule)}\n\n`;
    const kept =
      keep && readKeepKey(note.yaml, name).keep === true
        ? `${keepBlock()}\n\n`
        : '';
    return brk + kept;
  }

  /**
   * US-6.5 | Definitions, AC-11: the single embed of a wrapper, read as every
   * embed is read, or null when `content` is not one note embed.
   *
   * `content` is a wrapper when, ignoring whitespace, it is exactly one embed
   * in wiki or markdown syntax. The markdown destination is read by
   * `parseEmbedDestination` (`<…>`, a title after it), and path and heading
   * are looked up together by `resolve`, so percent escapes are decoded in
   * both and a path may be relative or lack `.md`. Returns the path part as
   * written (for reports), the target note and the decoded heading (null for
   * a whole-note embed). A web address, a missing target or a file that is no
   * note gives null. Reports nothing (US-8.5 AC-1).
   */
  private readWrapper(
    content: string,
    path: string,
  ): {rawPath: string; resolved: ResolvedTarget} | null {
    const trimmed = content.trim();
    const wiki = trimmed.match(/^!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/);
    const md = trimmed.match(/^!\[[^\]]*\]\(([^)]+)\)$/);
    if (!wiki && !md) return null;
    const link = (wiki ? wiki[1] : parseEmbedDestination(md![1]).path).trim();
    if (isWebAddress(link)) return null;
    const resolved = this.resolve(link, path);
    if (resolved.missing || !this.isMarkdownPath(resolved.path)) return null;
    const anchor = resolved.anchor === null ? null : resolved.anchor.trim();
    return {
      rawPath: link.split('#')[0].trim(),
      resolved: {...resolved, anchor},
    };
  }

  /**
   * US-6.5 | Definitions, AC-11, AC-12: returns the wrapped embed when
   * `content` is a pass-through wrapper, otherwise null.
   *
   * A wrapper (`readWrapper`) is a pass-through when its embed is an anchor
   * embed or its target is effectively heading-first. `lineMap` gives the
   * source line of each line of `content`; the embed's line goes with it.
   */
  private matchPassThrough(
    content: string,
    path: string,
    lineMap: number[],
  ): PassThrough | null {
    const wrapper = this.readWrapper(content, path);
    if (wrapper === null) return null;
    const {rawPath, resolved} = wrapper;
    if (
      resolved.anchor === null &&
      !this.isEffectivelyHeadingFirst(resolved.path)
    )
      return null;
    const line =
      lineMap[content.split('\n').findIndex((l) => l.trim() !== '')] ?? 0;
    return {
      rawPath,
      target: resolved.path,
      anchor: resolved.anchor,
      ambiguity: resolved.ambiguity,
      line,
    };
  }

  /**
   * US-1.2 "missing heading"; US-6.5 | AC-12; US-1.5 | AC-5: the report of a
   * section embed whose heading the note does not have. One warning, one
   * detail (`<note>#<heading>`, the embedding note and the embed's line), and
   * the comment that stands in the output for the section. The only place
   * this report is made for an embed.
   */
  private missingSection(
    target: string,
    anchor: string,
    file: string,
    line: number,
  ): string {
    const anchorRef = `${target}#${anchor}`;
    const message = `Missing heading anchor: ${anchorRef}`;
    this.warnings.push(`Warning: ${message}`);
    this.warningDetails.push({message, link: anchorRef, file, line});
    return `\n<!-- Warning: ${commentText(message)} -->\n`;
  }

  /**
   * US-6.5 | AC-1, AC-6 to AC-8, AC-12, "What the pass-through produces"
   * (OD-6): expand a pass-through at the wrapper's `depth`.
   *
   * A whole-file target is processed as if embedded directly at `depth`: its
   * own prefix is not consulted and its title replaces its first heading. An
   * anchor target is the named section moved to `depth` with its text kept;
   * a heading the target does not have is reported by `missingSection`.
   * The wrapper's link anchor is the heading the pass-through shows.
   */
  private expandPassThrough(
    pt: PassThrough,
    path: string,
    depth: number,
  ): string {
    const base = this.basename(path);
    if (pt.anchor === null) {
      // US-9.3 | AC-3: the wrapper keeps what it writes; a repeated target is the comment.
      const inner =
        this.repeatOf(pt.target, path, pt.line) ??
        this.processMarkdown(pt.target, true, depth - 1, 0, depth, false, {
          file: path,
          line: pt.line,
        });
      this.headingMap.set(
        path,
        this.headingMap.get(pt.target) ??
          titleFromBasename(this.basename(pt.target)),
      );
      return inner;
    }

    const raw = this.processMarkdown(pt.target, false).replace(
      /<!-- __v[se]__:[^\s>]+ -->/g,
      '',
    );
    const section = this.extractSection(raw, pt.anchor);
    if (section === null)
      return this.missingSection(pt.target, pt.anchor, path, pt.line);
    // US-9.8 AC-2: a section embed carries the note's `o2t-break` block too
    // (processMarkdown's own block is sliced away with the rest of the note).
    const withBreak = this.prefixBlocks(pt.target, true) + section;
    // The section starts with its anchor heading (never inside a code block).
    const shown = section
      .split('\n')
      .map((l) => matchHeading(l.replace(LINE_MARKER, '')))
      .find((h) => h !== null);
    this.headingMap.set(
      path,
      shown ? shown.rest.trim() : titleFromBasename(base),
    );
    // US-2.3 | AC-3 to AC-5: link conversion finds where the note is.
    return (
      '\n' +
      this.wrapWithSentinel(
        this.shiftSectionTo(withBreak, depth, base, {
          file: path,
          line: pt.line,
        }),
        pt.target,
      ) +
      '\n'
    );
  }

  /**
   * US-6.3 | AC-4, AC-7: the depth a section embed's shallowest heading lands
   * at — one below the last original heading above the embed, else one below
   * the embedding file.
   */
  private sectionDepth(context: EmbedContext): number {
    return context.lastOriginal > 0
      ? context.lastOriginal + 1
      : context.depth + 1;
  }

  /**
   * Parse the numeric prefix depth from a filename.
   * e.g. "1.3.2 Magic.md" → 3, "01.03 Rules.md" → 2, "Overview.md" → null.
   * Leading zeros are accepted (01 counts as one segment).
   */
  /**
   * Returns true if the given vault file (by resolved path) is "effectively
   * heading-first": its first non-empty line is a heading, OR it is itself a
   * pass-through (single embed) whose target is recursively effectively heading-first.
   * Anchor embeds are trivially heading-first by definition.
   * Uses its own visited-set guard (does NOT touch processedStack).
   */
  private isEffectivelyHeadingFirst(
    filePath: string,
    visited: Set<string> = new Set(),
  ): boolean {
    if (!this.files.has(filePath)) return false;
    if (visited.has(filePath)) return false;

    const raw = this.readNote(filePath).body;
    const firstNonEmpty = raw.split('\n').find((l) => l.trim() !== '');
    if (firstNonEmpty === undefined) return false;
    if (matchHeading(firstNonEmpty) !== null) return true;

    // Not heading-first on its own — check if it is a wrapper (US-6.5 AC-11).
    const wrapper = this.readWrapper(raw, filePath);
    if (wrapper === null) return false;
    const {resolved} = wrapper;
    if (resolved.anchor !== null) return true; // anchor embed is trivially heading-first

    visited.add(filePath);
    return this.isEffectivelyHeadingFirst(resolved.path, visited);
  }

  /**
   * US-1.2 | Recursive embedding; US-6.3 | AC-4, AC-7: expand the wiki embeds
   * of one source line. `context` carries the embedding file's depth, the last
   * original heading above this line and the line number for warnings.
   */
  private processWikiEmbeds(
    content: string,
    currentFile: string,
    context: EmbedContext,
  ): string {
    return content.replace(
      /!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g,
      (_m, rawLink, display) => {
        const link = rawLink.trim();
        if (isWebAddress(link)) {
          // US-2.6 | AC-2: the alias becomes the alt text, as for local images.
          return `![${display ? display.trim() : ''}](${link})`;
        }
        const resolved = this.resolve(link, currentFile);
        if (resolved.missing) {
          this.stats.missingReferences += 1;
          this.report('Missing include', link, currentFile, context.line);
          return `\n<!-- Warning: Missing include -->\n`;
        }
        if (resolved.ambiguity !== null) {
          this.report(resolved.ambiguity, link, currentFile, context.line);
        }
        // US-1.6: a note embedded in a sentence.
        if (this.isMarkdownPath(resolved.path) && context.inSentence) {
          const text = this.sentenceText(
            resolved.path,
            resolved.anchor,
            currentFile,
            context.line,
          );
          if (text !== null) return text;
          this.report(NOT_ONE_PARAGRAPH, link, currentFile, context.line);
        }
        if (this.isMarkdownPath(resolved.path) && context.quoted) {
          return this.quotedNote(
            resolved.path,
            resolved.anchor,
            link,
            currentFile,
            context.line,
          );
        }
        if (this.isMarkdownPath(resolved.path)) {
          if (resolved.anchor !== null) {
            // Heading-anchored embed: process the whole file without auto-heading so
            // original headings are preserved, then slice out only the matching section.
            const processed = this.processMarkdown(resolved.path, false);
            let section = this.extractSection(processed, resolved.anchor);
            if (section === null) {
              return this.missingSection(
                resolved.path,
                resolved.anchor,
                currentFile,
                context.line,
              );
            }
            // US-9.8 AC-2: the section carries the note's `o2t-break` block
            // (processMarkdown's own block is sliced away above).
            section = this.prefixBlocks(resolved.path, true) + section;
            if (this.options.normaliseHeadings === true) {
              section = this.shiftSectionTo(
                section,
                this.sectionDepth(context),
                this.basename(resolved.path),
                {file: currentFile, line: context.line},
              );
            }
            // US-2.3 | AC-3 to AC-5: link conversion finds where the note is.
            return `\n${this.wrapWithSentinel(section, resolved.path)}\n`;
          }
          // US-9.3 | AC-2: an entry note compiled before becomes a comment.
          return (
            this.repeatOf(resolved.path, currentFile, context.line) ??
            this.processMarkdown(
              resolved.path,
              true,
              context.depth,
              context.lastOriginal,
              null,
              false,
              {file: currentFile, line: context.line},
            )
          );
        }
        const alt = display ? display.trim() : '';
        return this.assetTag(resolved.path, alt);
      },
    );
  }

  /**
   * Given fully-processed markdown content (which may contain provenance sentinels)
   * and a heading anchor string, extract the lines from the matching heading up to
   * (but not including) the next heading of equal or higher level.
   *
   * Heading text matching is case-insensitive. Returns null when no heading matches.
   * With `ownOnly`, only the headings of the note itself (not of the notes it
   * embeds, inside nested sentinels) start or end the section (US-1.5 AC-5).
   */
  private extractSection(
    content: string,
    anchor: string,
    ownOnly = false,
  ): string | null {
    const lines = content.split('\n');
    const inCode = codeBlockMask(lines);
    const normalizedAnchor = anchor.toLowerCase().trim();

    let startIdx = -1;
    let targetLevel = 0;
    let nesting = 0;

    for (let i = 0; i < lines.length; i++) {
      // Ignore provenance sentinel comment lines
      if (/<!-- __v[se]__:[^\s>]+ -->/.test(lines[i])) {
        nesting += lines[i].startsWith(InMemoryVaultCompiler.SB) ? 1 : -1;
        continue;
      }
      // US-1.5 | AC-5: with `ownOnly`, headings of embedded notes do not count.
      if (ownOnly && nesting > 1) continue;

      // KD-3: a line inside a code block is never a heading.
      const heading = inCode[i]
        ? null
        : matchHeading(lines[i].replace(LINE_MARKER, ''));
      if (heading && heading.rest.trim() !== '') {
        const level = heading.level;
        const text = heading.rest.trim().toLowerCase();
        if (startIdx === -1 && text === normalizedAnchor) {
          startIdx = i;
          targetLevel = level;
        } else if (startIdx !== -1 && level <= targetLevel) {
          // Next heading of equal or higher importance — stop here
          return lines.slice(startIdx, i).join('\n').trim();
        }
      }
    }

    if (startIdx === -1) return null; // anchor not found
    return lines.slice(startIdx).join('\n').trim();
  }

  /**
   * US-1.2 | Recursive embedding (markdown syntax); US-6.3 | AC-4, AC-7: the
   * markdown-syntax twin of `processWikiEmbeds`, with the same `context`.
   */
  private processMarkdownEmbeds(
    content: string,
    currentFile: string,
    context: EmbedContext,
  ): string {
    return content.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt, rawPath) => {
      // Already-processed asset references (e.g. assets/shared.png from a prior embed pass) — pass through
      // without re-resolving, so the same source is not re-registered by the magic basename search.
      if (/^(?:\.\.\/|\.\/)?assets\//.test(rawPath)) {
        return _m;
      }
      const destination = parseEmbedDestination(rawPath);
      // US-2.6 | AC-1: images from the web stay as written.
      if (isWebAddress(destination.path)) {
        return _m;
      }
      const resolved = this.resolve(destination.path, currentFile);
      if (resolved.missing) {
        if (this.usedAssetNames.has(this.basename(destination.path))) {
          return _m;
        }
        this.stats.missingReferences += 1;
        this.report(
          'Missing asset',
          destination.path,
          currentFile,
          context.line,
        );
        return `<!-- Warning: Missing asset -->`;
      }
      if (resolved.ambiguity !== null) {
        this.report(
          resolved.ambiguity,
          destination.path,
          currentFile,
          context.line,
        );
      }
      // US-1.6: a note embedded in a sentence.
      if (this.isMarkdownPath(resolved.path) && context.inSentence) {
        const text = this.sentenceText(
          resolved.path,
          resolved.anchor,
          currentFile,
          context.line,
        );
        if (text !== null) return text;
        this.report(
          NOT_ONE_PARAGRAPH,
          destination.path,
          currentFile,
          context.line,
        );
      }
      if (this.isMarkdownPath(resolved.path) && context.quoted) {
        return this.quotedNote(
          resolved.path,
          resolved.anchor,
          destination.path,
          currentFile,
          context.line,
        );
      }
      if (this.isMarkdownPath(resolved.path)) {
        if (resolved.anchor !== null) {
          // Heading-anchored embed: extract only the matching section.
          const processed = this.processMarkdown(resolved.path, false);
          let section = this.extractSection(processed, resolved.anchor);
          if (section === null) {
            return this.missingSection(
              resolved.path,
              resolved.anchor,
              currentFile,
              context.line,
            );
          }
          // US-9.8 AC-2: the section carries the note's `o2t-break` block
          // (processMarkdown's own block is sliced away above).
          section = this.prefixBlocks(resolved.path, true) + section;
          if (this.options.normaliseHeadings === true) {
            section = this.shiftSectionTo(
              section,
              this.sectionDepth(context),
              this.basename(resolved.path),
              {file: currentFile, line: context.line},
            );
          }
          // US-2.3 | AC-3 to AC-5: link conversion finds where the note is.
          return `\n${this.wrapWithSentinel(section, resolved.path)}\n`;
        }
        // US-9.3 | AC-2: an entry note compiled before becomes a comment.
        return (
          this.repeatOf(resolved.path, currentFile, context.line) ??
          this.processMarkdown(
            resolved.path,
            true,
            context.depth,
            context.lastOriginal,
            null,
            false,
            {file: currentFile, line: context.line},
          )
        );
      }
      const tag = this.assetTag(resolved.path, alt);
      // US-2.6 | AC-3: an image keeps its title after the new path.
      return destination.title !== '' && tag.startsWith('![')
        ? `${tag.slice(0, -1)}${destination.title})`
        : tag;
    });
  }

  private sanitizeOutput(content: string): string {
    const portable = (target: string) =>
      target.startsWith('#') ||
      target.startsWith('assets/') ||
      /^https?:\/\//i.test(target) ||
      target.startsWith('mailto:');
    // US-1.4 | AC-2: links inside code stay as written.
    let code = codeRanges(content, isProvenanceLine);
    let result = content.replace(
      /<a\s+href="([^"]+)"/g,
      (_m, target, offset, source) => {
        if (inRanges(code, offset as number)) return _m;
        const clean = target.trim();
        if (portable(clean)) return _m;
        const message = 'Invalid output link';
        this.warnings.push(`Warning: ${message}`);
        const loc = this.findSourceLocation(source as string, offset as number);
        this.warningDetails.push({
          message,
          link: clean,
          file: loc.file,
          line: loc.line,
        });
        return '<!-- Warning: Invalid output link -->';
      },
    );
    code = codeRanges(result, isProvenanceLine);
    result = result.replace(
      /(?<!!)\[([^\]]*)\]\(([^)]+)\)/g,
      (_m, text, target, offset, source) => {
        if (inRanges(code, offset as number)) return _m;
        const clean = target.trim().replace(/^<|>$/g, '');
        if (portable(clean)) return _m;
        const message = 'Invalid markdown link';
        this.warnings.push(`Warning: ${message}`);
        const loc = this.findSourceLocation(source as string, offset as number);
        this.warningDetails.push({
          message,
          link: clean,
          file: loc.file,
          line: loc.line,
        });
        return `<!-- Warning: ${commentText(message)} -->`;
      },
    );
    return result;
  }

  /**
   * US-2.3 | AC-1 to AC-7: turns links into anchors Obsidian finds. Links in
   * heading lines go first, so that every other anchor is written from the
   * headings' final text. Each phase reads wiki and markdown links in one
   * scan, in document order, so warnings come in source order and a
   * converted link is never read a second time.
   */
  private convertLinks(content: string): string {
    // Which output heading is which source heading is decided on the text
    // before any link in a heading is converted (`## See [[Pools]]`).
    const sourceTexts = this.outlineOf(content).headings.map((h) => h.text);
    const headingsDone = this.convertLinkPhase(content, true, sourceTexts);
    const done = this.convertLinkPhase(headingsDone, false, sourceTexts);
    this.finishDetails(done, sourceTexts);
    return done;
  }

  /**
   * US-9.5 | AC-8, AC-13: turns each pending detail block into its text; the
   * placeholder stays where it is. The links of its string values are
   * converted at the placeholder's place,
   * when every heading's final text is known, by the body rules; a link that
   * becomes an in-book link is written in Obsidian's heading form; one that
   * gets no target keeps its text (the warning stays). Warnings name the
   * note and the key's line.
   */
  private finishDetails(content: string, sourceTexts: string[]): void {
    if (!this.entryBlocks.some((block) => typeof block !== 'string')) return;
    const doc = this.outlineOf(content);
    for (const found of content.matchAll(/^<!-- __ventry__:(\d+) -->$/gm)) {
      const index = Number(found[1]);
      const block = this.entryBlocks[index];
      if (typeof block === 'string') continue;
      const items = block.items.map((item) => {
        if (typeof item.value !== 'string') return item;
        const at: LinkPlace = {
          doc,
          sourceTexts,
          headingLines: false,
          offset: found.index,
          source: content,
          location: {file: block.path, line: item.line},
        };
        return {
          ...item,
          value: this.reportDetailLinksOnce(() =>
            this.convertDetailValue(item.value as string, at),
          ),
        };
      });
      this.entryBlocks[index] = detailBlockText(items);
    }
  }

  /**
   * US-9.5 | AC-8, AC-13: runs `convert` and keeps only the warnings it adds
   * that were not reported before for the same message, note and line — a
   * note embedded twice has two blocks and one problem (US-1.4 AC-6 rule, as
   * `reportOnce`).
   */
  private reportDetailLinksOnce<T>(convert: () => T): T {
    const startWarnings = this.warnings.length;
    const startDetails = this.warningDetails.length;
    const result = convert();
    const added = this.warningDetails.splice(startDetails);
    const addedText = this.warnings.splice(startWarnings);
    added.forEach((detail, i) => {
      const key = `${detail.message}\u0000${detail.file}\u0000${detail.line}`;
      if (this.reported.has(key)) return;
      this.reported.add(key);
      this.warningDetails.push(detail);
      if (addedText[i] !== undefined) this.warnings.push(addedText[i]);
    });
    return result;
  }

  /**
   * US-9.5 | AC-8: the links of one detail value, converted as in body text
   * and written in the heading form `[[#anchor|text]]` (`headingForm`); a
   * result that is a warning comment becomes the link's own text
   * (`flattenLinks`); an external link, an asset link and an embed (not read
   * by `LINK`) stay as converted.
   */
  private convertDetailValue(text: string, at: LinkPlace): string {
    return text.replace(
      LINK,
      (
        m,
        rawLink?: string,
        display?: string,
        label?: string,
        rawPath?: string,
      ) => {
        const converted =
          rawLink !== undefined
            ? this.convertWikiLink(rawLink, display, at)
            : this.convertMarkdownLink(m, label ?? '', rawPath ?? '', at);
        return converted.startsWith('<!--')
          ? flattenLinks(m)
          : headingForm(converted);
      },
    );
  }

  /** US-8.4 | AC-5; US-9.5 | AC-13: the note and line a link of this place is reported at. */
  private locate(at: LinkPlace): {file: string; line: number} {
    return at.location ?? this.findSourceLocation(at.source, at.offset);
  }

  /**
   * US-2.3 | AC-1 to AC-7: one phase of `convertLinks` — the links on heading
   * lines (`headingLines`) or on all other lines.
   */
  private convertLinkPhase(
    content: string,
    headingLines: boolean,
    sourceTexts: string[],
  ): string {
    const doc = this.outlineOf(content);
    // US-1.4 | AC-2: links inside code stay as written.
    const code = codeRanges(content, isProvenanceLine);
    return content.replace(
      LINK,
      (
        m,
        rawLink?: string,
        display?: string,
        text?: string,
        rawPath?: string,
        ...rest: unknown[]
      ) => {
        const offset = rest[rest.length - 2] as number;
        const source = rest[rest.length - 1] as string;
        if (
          doc.isHeadingLine(offset) !== headingLines ||
          inRanges(code, offset)
        )
          return m;
        const at: LinkPlace = {doc, sourceTexts, headingLines, offset, source};
        return rawLink !== undefined
          ? this.convertWikiLink(rawLink, display, at)
          : this.convertMarkdownLink(m, text ?? '', rawPath ?? '', at);
      },
    );
  }

  /** US-2.3 | AC-1, AC-3 to AC-5; US-8.3: one wiki link `[[rawLink|display]]`. */
  private convertWikiLink(
    rawLink: string,
    display: string | undefined,
    at: LinkPlace,
  ): string {
    const raw = rawLink.trim();
    const label = display ? display.trim() : null;
    const hash = raw.indexOf('#');
    const headingPart = hash === -1 ? '' : raw.slice(hash + 1);
    const toHeading = headingPart.trim() !== '' && !headingPart.startsWith('^');
    if (hash === 0 && toHeading) {
      const same = this.sameNoteLink(headingPart, label, raw, null, at);
      if (same !== null) return same;
    }
    const resolved = this.resolve(raw, '');
    if (resolved.missing) {
      const loc = this.locate(at);
      const message = `Missing wiki link`;
      this.stats.missingReferences += 1;
      this.report(message, raw, loc.file, loc.line);
      return `<!-- Warning: ${commentText(message)} -->`;
    }
    if (resolved.ambiguity !== null) {
      const loc = this.locate(at);
      this.report(resolved.ambiguity, raw, loc.file, loc.line);
    }
    if (!this.isMarkdownPath(resolved.path)) {
      return `[[${raw}]]`;
    }
    // US-8.3: if the target file exists in the vault but was never embedded in
    // the compiled output, replace with a warning comment instead of a broken anchor.
    if (!this.headingMap.has(resolved.path)) {
      const loc = this.locate(at);
      const message = `link target '${raw}' not embedded in compiled output`;
      this.warnings.push(`Warning: ${message}`);
      this.warningDetails.push({
        message,
        link: raw,
        file: loc.file,
        line: loc.line,
      });
      return `<!-- Warning: link target '${commentText(raw)}' not embedded in compiled output -->`;
    }
    if (toHeading) {
      return this.headingLink(resolved.path, headingPart, label, raw, at);
    }
    return this.noteLink(resolved.path, label, raw, at);
  }

  /** US-2.3 | AC-1, AC-3 to AC-5: one markdown link `[text](rawPath)`. */
  private convertMarkdownLink(
    m: string,
    text: string,
    rawPath: string,
    at: LinkPlace,
  ): string {
    // Pass through external URLs and mailto: unchanged.
    if (/^https?:\/\//i.test(rawPath) || rawPath.startsWith('mailto:')) {
      return m;
    }
    if (rawPath.startsWith('#')) {
      // US-2.3 | AC-5: a heading of the same note; block links stay (#100).
      const headingPart = rawPath.slice(1);
      if (headingPart.trim() === '' || headingPart.startsWith('^')) return m;
      return this.sameNoteLink(headingPart, text || null, rawPath, m, at) ?? m;
    }

    const resolved = this.resolve(rawPath, '');
    if (resolved.missing) {
      if (this.isMarkdownPath(rawPath)) {
        const loc = this.locate(at);
        const message = `Missing markdown link`;
        this.stats.missingReferences += 1;
        this.report(message, rawPath, loc.file, loc.line);
        return `<!-- Warning: ${commentText(message)} -->`;
      }
      // Generated or existing asset references should not be reported as
      // missing source files.
      if (
        /^(?:\.\.\/|\.\/)assets\//.test(rawPath) ||
        this.usedAssetNames.has(this.basename(rawPath))
      ) {
        return m;
      }
      // Asset download link.
      const asset = this.sourceToAsset.get(resolved.path);
      if (asset) {
        return `[${text || this.basename(resolved.path)}](${asset})`;
      }
      const loc = this.locate(at);
      const message = `Missing asset link`;
      this.stats.missingReferences += 1;
      this.report(message, rawPath, loc.file, loc.line);
      return `<!-- Warning: ${commentText(message)} -->`;
    }
    if (resolved.ambiguity !== null) {
      const loc = this.locate(at);
      this.report(resolved.ambiguity, rawPath, loc.file, loc.line);
    }
    if (this.isMarkdownPath(resolved.path)) {
      const hash = rawPath.indexOf('#');
      const headingPart = hash === -1 ? '' : rawPath.slice(hash + 1);
      if (headingPart.trim() !== '' && !headingPart.startsWith('^')) {
        return this.headingLink(
          resolved.path,
          headingPart,
          text || null,
          rawPath,
          at,
        );
      }
      return this.noteLink(resolved.path, text || null, rawPath, at);
    }
    // For non-markdown assets: ensure registered, then return a portable link.
    // Call assetTag for its side-effect of registering the asset (if not already done).
    this.assetTag(resolved.path, text || this.basename(resolved.path));
    const assetRef = this.sourceToAsset.get(resolved.path)!;
    return `[${text || this.basename(resolved.path)}](${encodeAssetPath(assetRef)})`;
  }

  /**
   * US-2.3 | AC-3: a link to a whole note points at the first heading where
   * the note first appears in the output — its title, or the heading of the
   * only section embedded. The label is the link's own text, else the title.
   */
  private noteLink(
    path: string,
    label: string | null,
    raw: string,
    at: LinkPlace,
  ): string {
    const title =
      this.headingMap.get(path) || titleFromBasename(this.basename(path));
    return `[${label ?? title}](#${this.noteStartAnchor(path, null, title, raw, at)})`;
  }

  /**
   * US-2.3 | AC-5: a link to a heading of the note the link is written in,
   * in the part of the output that came from that note. Returns null when the
   * link's note is not known (the caller keeps its own handling).
   */
  private sameNoteLink(
    headingPart: string,
    label: string | null,
    raw: string,
    asWritten: string | null,
    at: LinkPlace,
  ): string | null {
    const file = this.locate(at).file;
    if (!this.files.has(file)) return null;
    const region = at.doc.regionAt(at.offset, file);
    return this.headingLink(file, headingPart, label, raw, at, {
      region,
      asWritten,
    });
  }

  /**
   * US-2.3 | AC-4, AC-5: a link to a heading (or heading path) of note
   * `path`. The heading is looked up in the note as Obsidian does; the label
   * is the link's own text, else the heading as written in the note. A
   * heading the note does not have, or that is not in the output, is
   * reported, and the link goes to where the note starts in the output. For a
   * link in the same note (`same`), only that part of the output counts, and
   * a missing heading keeps a markdown link as written.
   */
  private headingLink(
    path: string,
    headingPart: string,
    label: string | null,
    raw: string,
    at: LinkPlace,
    same: {region: number; asWritten: string | null} | null = null,
  ): string {
    const parts = headingPart.split('#').filter((part) => part.trim() !== '');
    const source = this.sourceHeadings(path);
    const index = new Outline(source).find(parts.map(linkKey));
    const loc = () => this.locate(at);
    if (index === -1) {
      const where = loc();
      this.report(
        `Missing heading anchor: ${raw}`,
        raw,
        where.file,
        where.line,
      );
      const written = parts[parts.length - 1].trim();
      if (same !== null) {
        return (
          same.asWritten ??
          `[${label ?? written}](#${parts.map((part) => encodeAnchor(part.trim())).join('#')})`
        );
      }
      return `[${label ?? written}](#${this.noteStartAnchor(path, null, null, raw, at)})`;
    }
    const text = source[index].text;
    const regions =
      same !== null && same.region !== -1
        ? [same.region]
        : at.doc.regionsOf(path);
    for (const region of regions) {
      const placed = this.placeInRegion(at, region, path, index);
      if (placed !== -1)
        return `[${label ?? text}](#${this.anchorOf(placed, raw, at)})`;
    }
    const where = loc();
    const name = this.basename(path).replace(/\.md$/i, '');
    const message = `heading '${name}#${text}' not embedded in compiled output`;
    this.warnings.push(`Warning: ${message}`);
    this.warningDetails.push({
      message,
      link: raw,
      file: where.file,
      line: where.line,
    });
    const fallback = same !== null && same.region !== -1 ? same.region : null;
    return `[${label ?? text}](#${this.noteStartAnchor(path, fallback, null, raw, at)})`;
  }

  /**
   * US-2.3 | AC-3: the anchor of the first heading of `region`, else of the
   * note's first part of the output; else the title as text.
   */
  private noteStartAnchor(
    path: string,
    region: number | null,
    title: string | null,
    raw: string,
    at: LinkPlace,
  ): string {
    const regions = region !== null ? [region] : at.doc.regionsOf(path);
    for (const r of regions) {
      const first = at.doc.firstHeadingIn(r);
      if (first !== -1) return this.anchorOf(first, raw, at);
    }
    return encodeAnchor(
      anchorText(
        title ??
          (this.headingMap.get(path) || titleFromBasename(this.basename(path))),
      ),
    );
  }

  /**
   * US-2.3 | AC-2, AC-6: the anchor of output heading `index`, from the
   * headings' final text; reports warning W when no heading path tells it
   * apart from an earlier heading with the same text.
   */
  private anchorOf(index: number, raw: string, at: LinkPlace): string {
    const texts = at.headingLines
      ? at.sourceTexts
      : at.doc.headings.map((h) => h.text);
    const outline = new Outline(
      at.doc.headings.map((h, i) => ({level: h.level, text: texts[i]})),
    );
    const {anchor, duplicates} = outline.anchorFor(index);
    if (duplicates > 0) {
      const where = this.locate(at);
      this.report(
        `Heading "${texts[index]}" occurs ${duplicates} times and no heading path tells them apart; the link goes to the first`,
        raw,
        where.file,
        where.line,
      );
    }
    return anchor;
  }

  /**
   * US-2.3 | AC-4, AC-5: the output heading that source heading `index` of
   * `path` became in `region`, or -1. The note's own headings in the region
   * are matched to its source headings in order, by text; a first heading
   * that the title rule replaced (US-6.4) is the region's first heading. Of
   * the two readings — the region starts with an injected or replacing title,
   * or it does not — the one that places more headings wins.
   */
  private placeInRegion(
    at: LinkPlace,
    region: number,
    path: string,
    index: number,
  ): number {
    const source = this.sourceHeadings(path);
    const owned = at.doc.headings.flatMap((h, i) =>
      h.region === region ? [i] : [],
    );
    const align = (titled: boolean): Map<number, number> => {
      const placed = new Map<number, number>();
      let next = 0;
      owned.forEach((out, n) => {
        if (titled && n === 0) return;
        const key = headingKey(at.sourceTexts[out]);
        let m = next;
        while (m < source.length && headingKey(source[m].text) !== key) m++;
        if (m < source.length) {
          placed.set(m, out);
          next = m + 1;
        }
      });
      if (
        titled &&
        owned.length > 0 &&
        !placed.has(0) &&
        startsWithHeading(this.readNote(path).body)
      ) {
        placed.set(0, owned[0]);
      }
      return placed;
    };
    const plain = align(false);
    const titled = align(true);
    return (titled.size > plain.size ? titled : plain).get(index) ?? -1;
  }

  /** US-2.3 | AC-4, AC-7: the headings of note `path` as stored, outside code blocks. */
  private sourceHeadings(path: string): Heading[] {
    const lines = this.readNote(path).body.split('\n');
    const inCode = codeBlockMask(lines);
    return lines.flatMap((line, i) => {
      const heading = inCode[i] ? null : matchHeading(line);
      return heading && heading.rest.trim() !== ''
        ? [{level: heading.level, text: heading.rest.trim()}]
        : [];
    });
  }

  /**
   * US-2.3 | AC-3 to AC-7: the headings of the assembled document (outside
   * code blocks, location markers removed) and the parts each note fills,
   * read from the provenance sentinels. A heading belongs to the innermost
   * part around it.
   */
  private outlineOf(content: string): DocOutline {
    const sentinels = [...content.matchAll(/<!-- __v([se])__:(.*?) -->/g)];
    const regions: Array<{path: string; start: number; end: number}> = [];
    const open: number[] = [];
    const headings: Array<{
      level: number;
      text: string;
      offset: number;
      region: number;
    }> = [];
    const lineStarts: number[] = [];
    const headingStarts = new Set<number>();
    const lines = content.split('\n');
    const inCode = codeBlockMask(lines);
    let next = 0;
    let offset = 0;
    const consume = (upTo: number) => {
      while (next < sentinels.length && (sentinels[next].index ?? 0) < upTo) {
        const [, kind, path] = sentinels[next];
        const at = sentinels[next].index ?? 0;
        if (kind === 's') {
          regions.push({path, start: at, end: content.length});
          open.push(regions.length - 1);
        } else {
          const pos = open.map((r) => regions[r].path).lastIndexOf(path);
          if (pos !== -1) {
            regions[open[pos]].end = at;
            open.splice(pos);
          }
        }
        next++;
      }
    };
    lines.forEach((line, i) => {
      consume(offset);
      lineStarts.push(offset);
      const heading = inCode[i]
        ? null
        : matchHeading(line.replace(LINE_MARKER, ''));
      if (heading && heading.rest.trim() !== '') {
        headings.push({
          level: heading.level,
          text: heading.rest.trim(),
          offset,
          region: open.length > 0 ? open[open.length - 1] : -1,
        });
        headingStarts.add(offset);
      }
      offset += line.length + 1;
    });
    const lineStartOf = (pos: number): number => {
      let lo = 0;
      let hi = lineStarts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (lineStarts[mid] <= pos) lo = mid;
        else hi = mid - 1;
      }
      return lineStarts[lo];
    };
    return {
      headings,
      isHeadingLine: (pos) => headingStarts.has(lineStartOf(pos)),
      regionsOf: (path) =>
        regions.flatMap((r, i) => (r.path === path ? [i] : [])),
      regionAt: (pos, path) => {
        let best = -1;
        regions.forEach((r, i) => {
          if (
            r.path === path &&
            r.start <= pos &&
            pos < r.end &&
            (best === -1 || r.start >= regions[best].start)
          )
            best = i;
        });
        return best;
      },
      firstHeadingIn: (region) =>
        headings.findIndex(
          (h) =>
            h.offset >= regions[region].start && h.offset < regions[region].end,
        ),
    };
  }
}

function splitExtensionForUnique(name: string): {stem: string; ext: string} {
  const match = name.match(/^(.*)(\.[^.]+)$/);
  if (!match) {
    return {stem: name, ext: ''};
  }
  return {stem: match[1], ext: match[2]};
}
