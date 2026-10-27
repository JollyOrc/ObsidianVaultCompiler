/* eslint-disable @typescript-eslint/no-explicit-any */
import type { OutputWriter } from './output-writer.ts';
import { computeContentHash } from './utils.ts';

/**
 * US-4.2 | AC-1, AC-2: the part of the installed Text Mapper plugin the
 * compiler uses — its markdown code-block processor (v1.1.0 `main.js`).
 */
export interface TextMapperPluginLike {
  processMarkdown(
    source: string,
    el: HTMLElement,
    ctx: { docId: string; addChild(child: unknown): void },
  ): unknown;
}

/** US-4.2 | AC-2, US-4.4 | AC-2: DOM helpers, injected so tests can fake them. */
export interface MapDom {
  /** A fresh element the plugin draws into; never attached to the document. */
  createContainer(): HTMLElement;
  /** The drawn `<svg>` as text, with its namespace. */
  serialize(svg: Element): string;
}

export function altForTextMapper(code: string): string {
  const labeled = code.match(/\d{4}\s+\S+(?:\s+"([^"]+)")?/);
  if (labeled && labeled[1]) return labeled[1];
  const includeMatch = code.match(/include\s+(\S+)/);
  if (includeMatch) {
    return includeMatch[1].replace(/\.[^.]+$/, '') + ' Map';
  }
  return 'TextMapper Map';
}

/**
 * Extract all `include <filename>` directives from a text-mapper block.
 * Returns filenames in the order they appear.
 */
export function extractIncludes(code: string): string[] {
  const result: string[] = [];
  for (const line of code.split('\n')) {
    const match = line.match(/^include\s+(\S+)/i);
    if (match) result.push(match[1].trim());
  }
  return result;
}

/**
 * Build a placeholder comment for a text-mapper block that could not be rendered.
 * Never emits the raw block source or starts a code fence.
 */
export function buildPlaceholder(code: string, message = 'TextMapper rendering not available'): string {
  // code parameter intentionally ignored — we must not leak it into the output
  void code;
  return `\n<!-- Warning: TextMapper placeholder — ${message} -->\n`;
}

/**
 * Parse the intrinsic dimensions from an SVG string.
 * Prefers viewBox over explicit width/height attributes.
 * Falls back to 1024×1024 when no dimension information is present.
 */
export function parseSvgDimensions(svg: string): { width: number; height: number } {
  // Try viewBox first (most reliable for text-mapper SVG output)
  const viewBoxMatch = svg.match(/viewBox\s*=\s*["']([^"']+)["']/);
  if (viewBoxMatch) {
    const parts = viewBoxMatch[1].trim().split(/[\s,]+/);
    if (parts.length >= 4) {
      const w = parseFloat(parts[2]);
      const h = parseFloat(parts[3]);
      if (w > 0 && h > 0) return { width: Math.round(w), height: Math.round(h) };
    }
  }
  // Fall back to explicit width/height attributes
  const widthMatch = svg.match(/\bwidth\s*=\s*["']([0-9.]+)["']/);
  const heightMatch = svg.match(/\bheight\s*=\s*["']([0-9.]+)["']/);
  if (widthMatch && heightMatch) {
    const w = parseFloat(widthMatch[1]);
    const h = parseFloat(heightMatch[1]);
    if (w > 0 && h > 0) return { width: Math.round(w), height: Math.round(h) };
  }
  return { width: 1024, height: 1024 };
}

/**
 * Compute PNG output dimensions from SVG intrinsic dimensions.
 * Scales so that the longer edge equals `maxLong` (default 2048), preserving
 * the aspect ratio. Returns integer pixel values (no fractional pixels).
 */
export function computePngDimensions(
  svgWidth: number,
  svgHeight: number,
  maxLong = 2048
): { width: number; height: number } {
  const long = Math.max(svgWidth, svgHeight);
  const scale = maxLong / long;
  return {
    width: Math.round(svgWidth * scale),
    height: Math.round(svgHeight * scale),
  };
}

/**
 * US-4.2 | AC-1: the installed and enabled Text Mapper plugin, or null.
 *
 * Obsidian lists only enabled plugins in `app.plugins.plugins`; an entry
 * without `processMarkdown` is not a usable engine.
 */
export function getTextMapperPlugin(app: any): TextMapperPluginLike | null {
  const plugin = app?.plugins?.plugins?.['text-mapper'];
  return plugin && typeof plugin.processMarkdown === 'function' ? plugin : null;
}

/**
 * US-4.2 | AC-2, AC-5; US-4.6 | AC-1: draws one map with the plugin and returns
 * its `<svg>` as text.
 *
 * Calls `processMarkdown(code, container, ctx)` with the source unchanged on a
 * container that is never attached to the document; the plugin draws at once
 * in its render child's constructor, so `addChild` only has to accept the
 * child. No plugin, or no `<svg>` after the call (the plugin's parse error),
 * is a render failure.
 */
export async function renderMapSvg(
  plugin: TextMapperPluginLike | null,
  code: string,
  dom: MapDom,
): Promise<string> {
  if (plugin === null) {
    throw new Error('TextMapper plugin is not installed or enabled');
  }
  const container = dom.createContainer();
  const ctx = { docId: `vault-compiler-${computeContentHash(code)}`, addChild: () => undefined };
  await plugin.processMarkdown(code, container, ctx);
  const svg = container.querySelector('svg');
  if (!svg) {
    throw new Error('TextMapper could not draw this map');
  }
  return dom.serialize(svg);
}

/**
 * US-4.2 | AC-4; US-4.8 | AC-3: makes the plugin's SVG ready for the PNG.
 *
 * Applies exactly these transforms (SCAR-001):
 *   1. removes the first `<rect>` when it is the plugin's background: `fill`
 *      white and `x`, `y`, `width`, `height` equal to the root `viewBox`
 *      (so the PNG is transparent); no other `rect` is touched;
 *   2. adds `font-family: <font>` to the root `<svg>` `style` (appended to an
 *      existing style), with `&`, `"` and `<` escaped for the attribute;
 *   3. US-4.8 | AC-3: when `faceCss` is not empty, inserts
 *      `<style><![CDATA[faceCss]]></style>` as the first child of the root.
 */
export function prepareMapSvg(svg: string, font: string, faceCss = ''): string {
  let out = svg;
  const viewBox = out.match(/^<svg\b[^>]*\bviewBox="([^"]+)"/)?.[1]?.trim().split(/[\s,]+/).map(Number);
  const firstRect = out.match(/<rect\b[^>]*\/?>/);
  if (viewBox && viewBox.length === 4 && firstRect) {
    const attr = (name: string) => firstRect[0].match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
    const isWhite = ['white', '#fff', '#ffffff'].includes((attr('fill') ?? '').toLowerCase());
    const covers = ['x', 'y', 'width', 'height'].every((name, i) => Number(attr(name)) === viewBox[i]);
    if (isWhite && covers) {
      out = out.slice(0, firstRect.index!) + out.slice(firstRect.index! + firstRect[0].length);
    }
  }

  const escaped = font.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const rootMatch = out.match(/^<svg\b[^>]*>/);
  if (!rootMatch) return out;
  const root = rootMatch[0];
  const styled = /\bstyle="([^"]*)"/.test(root)
    ? root.replace(/\bstyle="([^"]*)"/, (_m, style: string) => `style="${style.replace(/;?\s*$/, '')}; font-family: ${escaped}"`)
    : root.replace(/^<svg\b/, `<svg style="font-family: ${escaped}"`);
  const style = faceCss === '' ? '' : `<style><![CDATA[${faceCss.replace(/]]>/g, ']]]]><![CDATA[>')}]]></style>`;
  return styled + style + out.slice(root.length);
}

/** US-4.8 | AC-2: the CSS generic font families. */
const GENERIC_FAMILIES = new Set([
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui',
  'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji', 'fangsong',
]);

/**
 * US-4.8 | AC-2: the family names of a CSS font list, without quotes.
 *
 * Splits on commas outside quotes, trims each name and removes one pair of
 * surrounding single or double quotes. Empty names are dropped.
 */
export function parseFontList(list: string): string[] {
  const names: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (const ch of list) {
    if (quote !== null) {
      if (ch === quote) quote = null;
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === ',') {
      names.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  names.push(current);
  return names
    .map(name => name.trim().replace(/^(["'])(.*)\1$/, '$2').trim())
    .filter(name => name !== '');
}

/**
 * US-4.8 | AC-1, AC-2: the font list for compiled maps.
 *
 * A non-empty setting is used as written (trimmed); otherwise the font list
 * Obsidian's maps inherit, read only then. A list without a generic family
 * gets `, sans-serif` appended; nothing readable gives `sans-serif`.
 */
export function resolveMapFont(setting: string, readObsidianFont: () => string | null): string {
  const chosen = setting.trim();
  const list = chosen !== '' ? chosen : (readObsidianFont() ?? '').trim();
  if (list === '') return 'sans-serif';
  const hasGeneric = parseFontList(list).some(name => GENERIC_FAMILIES.has(name.toLowerCase()));
  return hasGeneric ? list : `${list}, sans-serif`;
}

/** US-4.8 | AC-3: one `@font-face` rule as found in Obsidian's style sheets. */
export interface FontFaceSource {
  /** `font-family` as written in the rule (may be quoted). */
  family: string;
  /** `src` as written in the rule; empty for a rule without a source. */
  src: string;
  /** URL that relative `url(…)` values resolve against. */
  baseUrl: string;
  /** Other descriptors to keep, e.g. `font-weight`, `font-style`. */
  descriptors: Record<string, string>;
}

const FONT_MIME: Record<string, string> = {
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
};

/** US-4.8 | AC-3: base64 of bytes, without Node's Buffer (works on mobile). */
function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < view.length; i += 0x8000) {
    binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * US-4.8 | AC-3, AC-4: `@font-face` rules for every family of `list` that the
 * style sheets define, with every source turned into a `data:` URL.
 *
 * Faces are matched by family name without quotes, ignoring case; a face with
 * an empty `src` is skipped. `data:` sources are kept; other sources are
 * resolved against the face's `baseUrl` and read with `fetchBytes`. A face
 * whose file cannot be read is left out, and its family is reported once
 * (ignoring case) in `failed`.
 */
export async function embedFontFaces(
  list: string,
  faces: FontFaceSource[],
  fetchBytes: (url: string) => Promise<ArrayBuffer>,
): Promise<{ css: string; failed: string[] }> {
  const wanted = new Set(parseFontList(list).map(name => name.toLowerCase()));
  const rules: string[] = [];
  const failed: string[] = [];
  for (const face of faces) {
    const family = parseFontList(face.family)[0] ?? '';
    if (!wanted.has(family.toLowerCase()) || face.src.trim() === '') continue;
    try {
      let src = face.src;
      for (const match of face.src.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/g)) {
        const target = match[2];
        if (target.startsWith('data:')) continue;
        const absolute = new URL(target, face.baseUrl).href;
        const ext = absolute.split(/[?#]/)[0].split('.').pop()?.toLowerCase() ?? '';
        const mime = FONT_MIME[ext] ?? 'application/octet-stream';
        const data = `data:${mime};base64,${toBase64(await fetchBytes(absolute))}`;
        src = src.replace(match[0], `url("${data}")`);
      }
      const descriptors = Object.entries(face.descriptors)
        .filter(([, value]) => value.trim() !== '')
        .map(([name, value]) => `${name}: ${value}; `)
        .join('');
      rules.push(`@font-face { font-family: "${family}"; src: ${src}; ${descriptors}}`);
    } catch {
      if (!failed.some(name => name.toLowerCase() === family.toLowerCase())) failed.push(family);
    }
  }
  return { css: rules.join('\n'), failed };
}

/**
 * US-4.8 | AC-3: every `@font-face` rule of the document's style sheets.
 * Sheets that cannot be read (cross-origin) are skipped.
 */
export function collectFontFaces(doc: Document): FontFaceSource[] {
  const faces: FontFaceSource[] = [];
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const style = rule.style;
      const descriptors: Record<string, string> = {};
      for (const name of ['font-weight', 'font-style', 'font-stretch', 'unicode-range']) {
        descriptors[name] = style.getPropertyValue(name);
      }
      faces.push({
        family: style.getPropertyValue('font-family'),
        src: style.getPropertyValue('src'),
        baseUrl: sheet.href ?? doc.baseURI,
        descriptors,
      });
    }
  }
  return faces;
}

/** US-4.8 | AC-6: the font key of a font list (its content hash). */
export function mapFontKey(list: string): string {
  return computeContentHash(list);
}

/**
 * US-4.1, US-4.8 | AC-6: the file name of a map PNG, `<hash>_<key>.png`;
 * without a key, `<hash>_0001.png`. The only place map names are built.
 */
export function mapAssetName(hash: string, key?: string): string {
  return `${hash}_${key ?? '0001'}.png`;
}

/**
 * US-4.1, US-4.8 | AC-6: reads `<hash>_<key>.png` at the end of a
 * `textmapper/` path; null for any other path. The only place map names are
 * parsed.
 */
export function parseMapAssetRef(ref: string): { hash: string; key: string } | null {
  const match = ref.match(/textmapper\/([0-9a-fA-F]+)_([0-9a-zA-Z]+)\.png$/);
  return match ? { hash: match[1].toLowerCase(), key: match[2] } : null;
}

/** US-4.8 | AC-5: the map font of one compile. */
export interface MapFont {
  /** Font list written on every map. */
  family: string;
  /** Embedded `@font-face` rules, or ''. */
  css: string;
  /** Font key for map PNG names. */
  key: string;
  /** Families whose files could not be read (AC-4). */
  failed: string[];
}

/**
 * US-4.8 | AC-2 to AC-6: works out the map font once per compile — the list,
 * the embedded faces and the key.
 */
export async function prepareMapFont(setting: string): Promise<MapFont> {
  const family = resolveMapFont(setting, readObsidianNoteFont);
  const { css, failed } = await embedFontFaces(family, collectFontFaces(document), async url => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.arrayBuffer();
  });
  return { family, css, key: mapFontKey(family), failed };
}

/**
 * US-4.8 | AC-2: Obsidian's note font, from the computed `font-family` of a
 * `.markdown-rendered` probe element that is added for the reading only.
 */
export function readObsidianNoteFont(): string | null {
  const probe = document.body.createDiv({ cls: 'markdown-rendered' });
  probe.setCssStyles({ position: 'absolute', visibility: 'hidden' });
  try {
    return getComputedStyle(probe).fontFamily || null;
  } finally {
    probe.remove();
  }
}

/**
 * US-4.1, US-4.2, US-4.4, US-4.5, US-4.8: draws one map with the installed
 * plugin and writes it as a PNG with a transparent background and the map
 * font prepared for this compile (`prepareMapFont`).
 */
export async function renderTextMapperBlock(
  app: any,
  code: string,
  destinationPath: string,
  writer: OutputWriter,
  mapFont: MapFont,
): Promise<void> {
  const svg = await renderMapSvg(getTextMapperPlugin(app), code, {
    createContainer: () => document.createElement('div'),
    serialize: element => new XMLSerializer().serializeToString(element),
  });
  const prepared = prepareMapSvg(svg, mapFont.family, mapFont.css);
  const { width, height } = computePngDimensions(...Object.values(parseSvgDimensions(prepared)) as [number, number]);
  await writePngFromSvg(writer, prepared, destinationPath, width, height);
}

/**
 * US-4.5 | AC-8.1-W: Converts the SVG to PNG and writes it through the output
 * writer, which checks the path; an existing PNG is kept.
 */
async function writePngFromSvg(writer: OutputWriter, svg: string, destinationPath: string, width = 1024, height = 1024): Promise<void> {
  if (writer.exists(destinationPath)) return;
  const bytes = await svgToPngBytes(svg, width, height);
  await writer.writeBinaryIfAbsent(destinationPath, bytes);
}

async function svgToPngBytes(svg: string, width: number, height: number): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas context unavailable');
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(blob => {
          if (!blob) {
            reject(new Error('PNG conversion failed'));
            return;
          }
          blob.arrayBuffer().then(resolve).catch(reject);
        }, 'image/png');
      } catch (error) {
        reject(error);
      }
    };
    img.onerror = () => reject(new Error('SVG load failed'));
    img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
  });
}
