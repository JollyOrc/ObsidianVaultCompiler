import {
  slugify,
  titleFromFilename,
  headingLevel,
  startsWithHeading,
  stripLeadingHeading,
  isMarkdownFilename,
  computeContentHash,
  encodeAssetPath,
  normalizeAssetFilename,
} from './utils.ts';
import { altForTextMapper, buildPlaceholder } from './textmapper.ts';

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
  private stats = {
    filesProcessed: 0,
    assetsCopied: 0,
    assetsDeduplicated: 0,
    missingReferences: 0,
  };

  constructor(files: Record<string, string>, options?: Partial<CompilerOptions>) {
    Object.entries(files).forEach(([path, content]) => this.files.set(this.norm(path), content));
    this.options = {
      enableTextMapper: true,
      assetFolder: 'assets',
      ...options,
    };
  }

  compile(startFile: string): CompileResult {
    const root = this.norm(startFile);
    if (!this.files.has(root)) {
      throw new Error(`Starting file not found: ${startFile}`);
    }
    const assembled = this.processMarkdown(root, false);
    const converted = this.sanitizeOutput(this.convertLinks(assembled));
    return {
      content: this.stripSentinels(converted),
      warnings: this.warnings,
      warningDetails: [...this.warningDetails],
      stats: { ...this.stats },
    };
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

    const assembled = this.processMarkdown(root, false);
    const linked = this.convertLinks(assembled);

    // Collect all text-mapper asset references (assets/textmapper/<hash>_0001.png)
    // and optionally render them.
    const renderer = this.options.renderer;
    let mapsRendered = 0;
    let mapsDeduplicated = 0;

    // Track which hashes we have already (attempted to) render so we don't
    // call the renderer twice for the same source block.
    const renderedHashes = new Set<string>();

    // Replace each image reference to a textmapper PNG with either the real
    // asset path (after rendering) or a placeholder comment.
    const processed = await this.replaceTextMapperRefs(linked, async (assetRef, code) => {
      // assetRef is e.g. "assets/textmapper/abc123_0001.png"
      const hashMatch = assetRef.match(/([^/]+)_0001\.png$/);
      const hash = hashMatch ? hashMatch[1] : assetRef;

      if (renderedHashes.has(hash)) {
        mapsDeduplicated += 1;
        return assetRef; // already rendered; reuse the same asset path
      }
      renderedHashes.add(hash);

      if (!renderer || !renderer.isAvailable()) {
        this.warnings.push('Warning: TextMapper renderer not available');
        this.warningDetails.push({
          message: 'TextMapper renderer not available',
          link: assetRef,
          file: 'compiled-output',
          line: 0,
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
          file: 'compiled-output',
          line: 0,
        });
        return buildPlaceholder(code, msg);
      }
    });

    const sanitized = this.stripSentinels(this.sanitizeOutput(processed));
    return {
      content: sanitized,
      warnings: this.warnings,
      warningDetails: [...this.warningDetails],
      stats: { ...this.stats, mapsRendered, mapsDeduplicated },
    };
  }

  /**
   * Walk over `content` replacing each `![alt](assets/textmapper/hash_0001.png)`
   * reference by calling `replacer(assetRef, code)`.  `code` is recovered from
   * the in-memory text-mapper source map built during processMarkdown.
   */
  private async replaceTextMapperRefs(
    content: string,
    replacer: (assetRef: string, code: string) => Promise<string>,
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
      const replacement = replacer(assetRef, code).then(r => {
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

  private norm(path: string): string {
    return path.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\//, '').replace(/\/$/, '');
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

  private resolve(raw: string, currentFile: string): ResolvedTarget {
    if (this.options.resolve) {
      const resolvedPath = this.options.resolve(raw.trim(), currentFile);
      if (resolvedPath) {
        let anchor: string | null = null;
        let link = raw.trim();
        if (link.includes('#')) {
          const split = link.split('#');
          link = split[0];
          anchor = decodeURIComponent(split.slice(1).join('#'));
        }
        return { path: this.norm(resolvedPath), anchor, missing: false };
      }
    }

    let link = decodeURIComponent(raw.trim());
    let anchor: string | null = null;
    if (link.includes('#')) {
      const split = link.split('#');
      link = split[0];
      anchor = split.slice(1).join('#');
    }

    const currentDir = this.parent(currentFile);

    // Direct attempts.
    const directCandidates = [link, this.join(currentDir, link), this.join('', link)];
    for (const candidate of directCandidates) {
      const normalized = this.norm(candidate);
      if (this.files.has(normalized)) {
        return { path: normalized, anchor, missing: false };
      }
      // Case-insensitive exact.
      const exactInsensitive = [...this.files.keys()].find(k => k.toLowerCase() === normalized.toLowerCase());
      if (exactInsensitive) {
        return { path: exactInsensitive, anchor, missing: false };
      }
      // Append markdown extension for targets without a recognized extension.
      if (!/\.[A-Za-z0-9]+$/.test(normalized)) {
        const withMd = normalized + '.md';
        if (this.files.has(withMd)) {
          return { path: withMd, anchor, missing: false };
        }
      }
    }

    // Magic search by basename.
    let targetBase = this.basename(link) || link;
    if (!/\.[A-Za-z0-9]+$/.test(targetBase)) {
      targetBase += '.md';
    }
    const matches = [...this.files.keys()].filter(key => this.basename(key).toLowerCase() === targetBase.toLowerCase());
    if (matches.length > 0) {
      const chosen = [...matches].sort()[0];
      if (matches.length > 1) {
        this.warnings.push(`Warning: Ambiguous filename ${targetBase}; using ${chosen}`);
      }
      return { path: chosen, anchor, missing: false };
    }

    this.stats.missingReferences += 1;
    this.warnings.push(`Warning: Missing include`);
    return { path: link, anchor, missing: true };
  }

  private isMarkdownPath(path: string): boolean {
    return isMarkdownFilename(this.basename(path));
  }

  private assetTag(sourcePath: string, alt: string): string {
    if (this.sourceToAsset.has(sourcePath)) {
      const existing = this.sourceToAsset.get(sourcePath)!;
      this.stats.assetsDeduplicated += 1;
      return this.formatAsset(encodeAssetPath(existing), alt, sourcePath);
    }

    const base = this.basename(sourcePath);
    const normalizedBase = normalizeAssetFilename(base);
    let unique = normalizedBase;
    if (this.usedAssetNames.has(unique)) {
      const { stem, ext } = splitExtensionForUnique(normalizedBase);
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
    return this.formatAsset(encodeAssetPath(assetRef), alt, sourcePath);
  }

  private formatAsset(assetRef: string, alt: string, sourcePath: string): string {
    const lower = sourcePath.toLowerCase();
    if (/\.(png|jpg|jpeg|gif|svg|webp|bmp|ico)$/.test(lower)) {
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

  private processMarkdown(path: string, autoHeading: boolean, parentDepth = 0, lastOriginalHeadingLevelInParent = 0): string {
    if (!this.files.has(path)) {
      this.stats.missingReferences += 1;
      this.warnings.push(`Warning: Missing include`);
      return `\n<!-- Warning: Missing include -->\n`;
    }

    if (this.processedStack.includes(path)) {
      return `\n<!-- Circular dependency avoided: ${this.basename(path)} -->\n`;
    }

    this.processedStack.push(path);
    this.stats.filesProcessed += 1;

    let content = this.files.get(path)!;
    try {
      // Basic readability check.
      // eslint-disable-next-line no-control-regex
      if (content.match(/[\x00-\x08]/)) {
        throw new Error('binary');
      }
    } catch {
      this.warnings.push(`Warning: Unreadable file: ${this.basename(path)}`);
      this.processedStack.pop();
      return `\n<!-- Warning: Unreadable file: ${this.basename(path)} -->\n`;
    }

    const originalFirstIsHeading = startsWithHeading(content);

    // TextMapper rendering.
    if (this.options.enableTextMapper) {
      content = this.processTextMapperFences(content, (code) => {
        const alt = altForTextMapper(code);
        const hash = computeContentHash(code);
        const filename = `${hash}_0001.png`;
        const assetRef = `${this.options.assetFolder}/textmapper/${filename}`;
        // Record the source so compileAsync can pass it to the renderer.
        this.textMapperSources.set(assetRef, code);
        return `![${alt}](${assetRef})`;
      });
    } else {
      // Keep the raw fence but add a warning comment so readers know rendering is disabled.
      content = this.processTextMapperFences(content, (code) => {
        return `\`\`\`text-mapper\n${code}\n\`\`\`\n<!-- Warning: TextMapper rendering is disabled -->`;
      });
    }

    // Remove Obsidian control command fences.
    const controlLanguages = [
      'meta-bind-embed',
      'leaflet',
      'calendarium',
      'compressed-json',
      'dataview',
      'dataviewjs',
    ];
    for (const lang of controlLanguages) {
      const fence = new RegExp('```' + lang.replace(/-/g, '\\-') + '[\\s\\S]*?```', 'g');
      content = content.replace(fence, '');
    }

    // Remove SerializedQuery comment delimiters while preserving their listed
    // embeds for expansion.
    // Remove Dataview Serializer command markers.
    content = content.replace(/<!--\s*QueryToSerialize:[\s\S]*?-->/g, '');

    // Remove SerializedQuery and Dataview Serializer markers while keeping
    // their nested list entries available for ToC expansion.
    content = content.replace(/<!--\s*QueryToSerialize:[\s\S]*?-->/g, '');
    content = content.replace(/<!--\s*SerializedQuery:[\s\S]*?-->/g, '');

    let inSerializedQuery = false;
    content = content
      .split('\n')
      .map(line => {
        if (/SerializedQuery|QueryToSerialize/i.test(line)) {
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
    // Pre-scan: collect explicitly-embedded paths without counting missing refs.
    // Save and restore the counter so this read-only scan doesn't pollute stats.
    const _savedMissing = this.stats.missingReferences;
    content.replace(/!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g, (_, link: string) => {
      const r = this.resolve(link.trim(), path);
      if (!r.missing) explicitEmbeds.add(r.path);
      return '';
    });
    content.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_: string, _alt: string, rawPath: string) => {
      const r = this.resolve(rawPath, path);
      if (!r.missing && this.isMarkdownPath(r.path)) explicitEmbeds.add(r.path);
      return '';
    });
    this.stats.missingReferences = _savedMissing; // restore — scan is read-only

    content = content
      .split('\n')
      .map(line => {
        const listMatch = line.match(/^(\s*(?:[-*]|\d+\.)\s+)(.*)$/);
        if (!listMatch) return line;
        const prefix = listMatch[1];
        const rest = listMatch[2].trim();
        const indentation = (prefix.match(/^\s*/) || [''])[0];
        const embedWiki = rest.match(/^!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]$/);
        if (embedWiki) {
          return `${indentation}![[${embedWiki[1]}]]`;
        }
        const embedMd = rest.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
        if (embedMd) {
          return `${indentation}![${embedMd[1]}](${embedMd[2]})`;
        }
        const wiki = rest.match(/^\[\[([^\]]+)\]\]$/);
        if (wiki) {
          const resolved = this.resolve(wiki[1], path);
          if (!resolved.missing && this.isMarkdownPath(resolved.path)
              && !explicitEmbeds.has(resolved.path)) {
            // Only expand [[link]] → ![[link]] when the file is not already
            // referenced by an explicit embed earlier in this file.
            const indentation = prefix.match(/^\s*/)?.[0] ?? '';
            return `${indentation}![[${wiki[1]}]]`;
          }
        }
        return line;
      })
      .join('\n');

    // ── Heading normalisation (applied before embed expansion) ──────────────────────
    // When normaliseHeadings is on, compute targetDepth for this file and
    // shift its own headings before expanding embeds (so we only touch this
    // file's headings, not the already-normalised embedded content).
    let effectiveDepth = 0;
    let normalisedAsPreamble = false; // true when an injected title was prepended

    if (this.options.normaliseHeadings === true && autoHeading) {
      const base = this.basename(path);
      const prefixDepth = this.parsePrefixDepth(base);

      // Detect whether this file's content is preamble/headingless.
      const firstNonEmptyLine = content.split('\n').find(l => l.trim() !== '');
      const isContentPreamble = firstNonEmptyLine === undefined || !/^#{1,6}\s/.test(firstNonEmptyLine);

      // ── US-7.3: Pass-through detection ──────────────────────────────────────
      // A file is a pass-through if its content (after stripping surrounding whitespace)
      // is exactly one embed marker AND the target is effectively heading-first.
      const trimmedForPT = content.trim();
      const wikiPT = trimmedForPT.match(/^!\[\[([^\]|#]+)(?:#([^\]|]*))?(?:\|[^\]]*)?\]\]$/s);
      const mdPT   = trimmedForPT.match(/^!\[[^\]]*\]\(([^)#]+\.md)(?:#([^)]*))?\)$/s);

      if (wikiPT || mdPT) {
        const ptRawPath = wikiPT ? wikiPT[1].trim() : mdPT![1].trim();
        const ptAnchor  = wikiPT
          ? (wikiPT[2] != null ? wikiPT[2].trim() : null)
          : (mdPT![2] != null  ? mdPT![2].trim()  : null);

        const ptResolved = this.resolve(ptRawPath, path);
        const isPassThrough = !ptResolved.missing && this.isMarkdownPath(ptResolved.path) &&
          (ptAnchor !== null || this.isEffectivelyHeadingFirst(ptResolved.path));

        if (isPassThrough) {
          // Compute targetDepth for this pass-through file.
          let ptTargetDepth: number;
          if (prefixDepth !== null) {
            ptTargetDepth = prefixDepth;
            if (ptTargetDepth < parentDepth + 1) {
              const clampedTo = parentDepth + 1;
              const message = `Heading depth clamped: ${base} prefix depth ${prefixDepth} < parent depth ${parentDepth + 1}, clamped to ${clampedTo}`;
              this.warnings.push(`Warning: ${message}`);
              this.warningDetails.push({ message, link: base, file: path, line: 0 });
              ptTargetDepth = clampedTo;
            }
          } else {
            // No-prefix pass-through: max(parentDepth + 1, max(1, lastOriginalHeadingLevelInParent))
            ptTargetDepth = Math.max(parentDepth + 1, Math.max(1, lastOriginalHeadingLevelInParent));
          }

          this.headingMap.set(path, titleFromFilename(base));

          if (ptAnchor !== null) {
            // Anchor pass-through: extract section and normalise its heading to ptTargetDepth.
            const rawProcessed = this.processMarkdown(ptResolved.path, false);
            const rawStripped = rawProcessed.replace(/<!-- __v[se]__:[^\s>]+ -->/g, '');
            const section = this.extractSection(rawStripped, ptAnchor);
            if (section === null) {
              const message = `Missing heading anchor: ${ptResolved.path}#${ptAnchor}`;
              this.warnings.push(`Warning: ${message}`);
              this.warningDetails.push({ message, link: ptRawPath, file: path, line: 0 });
              this.processedStack.pop();
              return this.wrapWithSentinel('', path);
            }
            // Bidirectional shift so shallowest heading lands at ptTargetDepth.
            const secLines = section.split('\n');
            const secLevels = secLines
              .filter(l => /^#{1,6}\s/.test(l))
              .map(l => l.match(/^(#{1,6})/)![1].length);
            let secResult = section;
            if (secLevels.length > 0) {
              const shallowest = Math.min(...secLevels);
              const shift = ptTargetDepth - shallowest;
              let sectionClamped = false;
              secResult = secLines.map(line => {
                const m = line.match(/^(#{1,6})(\s.+)$/);
                if (!m) return line;
                const raw = m[1].length + shift;
                if (raw > 6) sectionClamped = true;
                return '#'.repeat(Math.min(6, Math.max(1, raw))) + m[2];
              }).join('\n');
              if (sectionClamped) {
                const msg = `Heading depth clamped to h6 in ${base}`;
                this.warnings.push(`Warning: ${msg}`);
                this.warningDetails.push({ message: msg, link: base, file: path, line: 0 });
              }
            }
            this.processedStack.pop();
            return this.wrapWithSentinel('\n' + secResult + '\n', path);
          } else {
            // Whole-file pass-through: expand target at ptTargetDepth - 1 as parent depth.
            const inner = this.processMarkdown(
              ptResolved.path, true, ptTargetDepth - 1, lastOriginalHeadingLevelInParent,
            );
            this.processedStack.pop();
            return this.wrapWithSentinel(inner, path);
          }
        }
      }
      // ── End of pass-through detection ────────────────────────────────────────

      // Not a pass-through. Compute targetDepth and normalise headings.
      let targetDepth: number;
      if (prefixDepth !== null) {
        targetDepth = prefixDepth;
        if (targetDepth < parentDepth + 1) {
          const clampedTo = parentDepth + 1;
          const message = `Heading depth clamped: ${base} prefix depth ${prefixDepth} < parent depth ${parentDepth + 1}, clamped to ${clampedTo}`;
          this.warnings.push(`Warning: ${message}`);
          this.warningDetails.push({ message, link: base, file: path, line: 0 });
          targetDepth = clampedTo;
        }
      } else if (!isContentPreamble) {
        // Heading-first no-prefix: parent's effectiveDepth + 1.
        targetDepth = parentDepth + 1;
      } else {
        // Preamble/headingless no-prefix: last original heading in parent + 1.
        // If no prior heading exists, fall back to parentDepth + 1 (one below embedding file).
        targetDepth = lastOriginalHeadingLevelInParent > 0
          ? lastOriginalHeadingLevelInParent + 1
          : parentDepth + 1;
      }
      effectiveDepth = targetDepth;
      normalisedAsPreamble = isContentPreamble;

      const { content: normContent, clamped } = this.applyHeadingNormalisation(content, targetDepth, path);
      content = normContent;
      if (clamped) {
        const message = `Heading depth clamped to h6 in ${base}`;
        this.warnings.push(`Warning: ${message}`);
        this.warningDetails.push({ message, link: base, file: path, line: 0 });
      }
    }

    // ── Build per-embed heading context (for US-7.2 lastOriginalHeadingLevel) ──
    // Scan the normalised (pre-expansion) content to record the last ORIGINAL
    // heading level before each embed. "Original" means literal headings in THIS
    // file's source; injected title (first heading for preamble files) is skipped.
    // This naturally excludes headings from prior embeds (AC-10 compliance).
    const wikiEmbedContexts: number[] = [];
    const mdEmbedContexts: number[] = [];
    {
      const normLines = content.split('\n');
      let lastOrigHdg = 0;
      let skipFirstHeading = normalisedAsPreamble; // skip injected title
      const wikiReScan = /!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g;
      const mdReScan   = /!\[([^\]]*)\]\(([^)]+)\)/g;
      for (const line of normLines) {
        const hm = line.match(/^(#{1,6})\s/);
        if (hm) {
          if (skipFirstHeading) skipFirstHeading = false;
          else lastOrigHdg = hm[1].length;
        }
        wikiReScan.lastIndex = 0;
        mdReScan.lastIndex   = 0;
        const lineEmbeds: Array<{ pos: number; isWiki: boolean }> = [];
        let wm: RegExpExecArray | null;
        while ((wm = wikiReScan.exec(line)) !== null) lineEmbeds.push({ pos: wm.index, isWiki: true });
        let mm: RegExpExecArray | null;
        while ((mm = mdReScan.exec(line))   !== null) lineEmbeds.push({ pos: mm.index, isWiki: false });
        lineEmbeds.sort((a, b) => a.pos - b.pos);
        for (const e of lineEmbeds) {
          if (e.isWiki) wikiEmbedContexts.push(lastOrigHdg);
          else           mdEmbedContexts.push(lastOrigHdg);
        }
      }
    }
    let wikiCtxIdx = 0;
    let mdCtxIdx   = 0;
    const getWikiContext = () => wikiEmbedContexts[wikiCtxIdx++] ?? 0;
    const getMdContext   = () => mdEmbedContexts[mdCtxIdx++]     ?? 0;

    // Process embedded assets and markdown.
    content = this.processWikiEmbeds(content, path, effectiveDepth, getWikiContext);
    content = this.processMarkdownEmbeds(content, path, effectiveDepth, getMdContext);

    // Auto heading.
    if (autoHeading && this.options.normaliseHeadings === true) {
      // Heading was already injected by applyHeadingNormalisation above.
      // Just register the title for link resolution.
      this.headingMap.set(path, titleFromFilename(this.basename(path)));
    } else if (autoHeading && this.options.normaliseHeadings === false) {
      // normaliseHeadings explicitly disabled: preserve source headings as-is.
      this.headingMap.set(path, titleFromFilename(this.basename(path)));
    } else if (autoHeading) {
      const base = this.basename(path);
      const title = titleFromFilename(base);
      const level = headingLevel(base);
      const heading = `${'#'.repeat(level)} ${title}`;
      this.headingMap.set(path, title);
      let body = content;
      if (originalFirstIsHeading) {
        body = stripLeadingHeading(body);
      }
      content = `${heading}\n\n${body.trim()}\n`;
    } else {
      this.headingMap.set(path, titleFromFilename(this.basename(path)));
    }

    this.processedStack.pop();
    // Wrap with provenance sentinel so post-assembly passes can attribute
    // warnings to the correct vault file (stripped from the final output).
    return this.wrapWithSentinel(content, path);
  }


  // ── Provenance sentinel helpers ─────────────────────────────────────────────
  // A begin/end sentinel pair is injected around each vault file's content block
  // so post-assembly passes (convertLinks, sanitizeOutput) can attribute warnings
  // to the correct source file rather than 'compiled-output'.
  // Sentinels are stripped from the final CompileResult.content.

  private static readonly SB = '<!-- __vs__:';  // sentinel begin prefix
  private static readonly SE = '<!-- __ve__:';  // sentinel end   prefix
  private static readonly SS = ' -->';           // sentinel suffix

  private wrapWithSentinel(content: string, path: string): string {
    const b = InMemoryVaultCompiler.SB + path + InMemoryVaultCompiler.SS;
    const e = InMemoryVaultCompiler.SE + path + InMemoryVaultCompiler.SS;
    return `${b}\n${content}\n${e}`;
  }

  /**
   * Given the assembled content string and a character offset within it, return
   * the vault file path and approximate line number for that position by
   * consulting the nearest enclosing provenance sentinel pair.
   */
  private findSourceLocation(content: string, offset: number): { file: string; line: number } {
    const beginRe = /<!-- __vs__:(.*?) -->/g;
    const endRe   = /<!-- __ve__:(.*?) -->/g;

    type Ev = { pos: number; kind: 'b' | 'e'; path: string };
    const evs: Ev[] = [];

    let m: RegExpExecArray | null;
    while ((m = beginRe.exec(content)) !== null) {
      evs.push({ pos: m.index, kind: 'b', path: m[1] });
    }
    while ((m = endRe.exec(content)) !== null) {
      evs.push({ pos: m.index, kind: 'e', path: m[1] });
    }
    evs.sort((a, b) => a.pos - b.pos);

    // Simulate a stack up to (but not past) the target offset.
    const stack: string[] = [];
    for (const ev of evs) {
      if (ev.pos >= offset) break;
      if (ev.kind === 'b') {
        stack.push(ev.path);
      } else {
        const top = stack.lastIndexOf(ev.path);
        if (top !== -1) stack.splice(top, 1);
      }
    }

    const file = stack[stack.length - 1] ?? 'compiled-output';

    // Compute approximate line within this file's sentinel block.
    if (file !== 'compiled-output') {
      const beginTag = InMemoryVaultCompiler.SB + file + InMemoryVaultCompiler.SS + '\n';
      let search = 0;
      let lastBegin = -1;
      while (true) {
        const p = content.indexOf(beginTag, search);
        if (p === -1 || p >= offset) break;
        lastBegin = p;
        search = p + 1;
      }
      if (lastBegin >= 0) {
        const sectionStart = lastBegin + beginTag.length;
        const line = content.slice(sectionStart, offset).split('\n').length;
        return { file, line };
      }
    }

    return { file: 'compiled-output', line: content.slice(0, offset).split('\n').length };
  }

  /** Strip all provenance sentinel comments from assembled content. */
  private stripSentinels(content: string): string {
    return content
      .replace(/<!-- __vs__:.*? -->\n?/g, '')
      .replace(/\n?<!-- __ve__:.*? -->/g, '');
  }


  /**
   * Process text-mapper fenced code blocks line by line.
   * Handles CRLF endings, empty blocks, and blocks nested inside other fences.
   * Calls `onBlock(code)` for each block and replaces the whole fence with the result.
   */
  private processTextMapperFences(
    content: string,
    onBlock: (code: string) => string
  ): string {
    const rawLines = content.split('\n');
    const result: string[] = [];
    let outerFenceLen = 0;  // >0 means we are inside a non-text-mapper fence
    let outerFenceChar = '';
    let inTm = false;
    let tmLines: string[] = [];

    for (const rawLine of rawLines) {
      const line = rawLine.replace(/\r$/, '');  // strip CRLF \r

      if (inTm) {
        const closeMatch = line.match(/^(`{3,})\s*$/);
        if (closeMatch && closeMatch[1].length === 3) {
          inTm = false;
          result.push(onBlock(tmLines.join('\n')));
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
        result.push(rawLine);
        continue;
      }

      // Not inside any fence — check for a new one
      const fenceMatch = line.match(/^(`{3,}|~{3,})(\S*)/);
      if (fenceMatch) {
        const backticks = fenceMatch[1];
        const lang = fenceMatch[2];
        if (backticks[0] === '`' && backticks.length === 3 && lang === 'text-mapper') {
          // Start of a text-mapper block — consume the opening line
          inTm = true;
          tmLines = [];
        } else {
          // Start of a non-text-mapper outer fence
          outerFenceLen = backticks.length;
          outerFenceChar = backticks[0];
          result.push(rawLine);
        }
        continue;
      }

      result.push(rawLine);
    }

    // Unclosed text-mapper fence at EOF — pass through unchanged
    if (inTm) {
      result.push('```text-mapper');
      result.push(...tmLines);
    }

    return result.join('\n');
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
   * Normalise the headings in a file's content for the given targetDepth.
   *
   * Algorithm (option b):
   *   - If no headings exist, return content unchanged (no heading injected).
   *   - Otherwise, remove the first heading and inject a filename-derived heading
   *     at targetDepth.  All remaining headings are shifted by
   *     (targetDepth − original_first_heading_level).
   *   - Headings that would exceed h6 are clamped to h6; `clamped` is set true.
   */
  private applyHeadingNormalisation(
    content: string,
    targetDepth: number,
    filePath: string,
  ): { content: string; clamped: boolean } {
    const lines = content.split('\n');

    // Detect preamble: first non-empty line is NOT a heading (or file is empty).
    const firstNonEmpty = lines.find(l => l.trim() !== '');
    const isPreamble = firstNonEmpty === undefined || !/^#{1,6}\s/.test(firstNonEmpty);

    if (!isPreamble) {
      // Heading-first: shift all headings uniformly so first heading → targetDepth.
      const firstIdx = lines.findIndex(l => /^#{1,6}\s/.test(l));
      const firstLevel = lines[firstIdx].match(/^(#{1,6})\s/)![1].length;
      const shift = targetDepth - firstLevel;
      let clamped = targetDepth > 6;
      const newLines = lines.map(line => {
        const m = line.match(/^(#{1,6})(\s.+)$/);
        if (!m) return line;
        const raw = m[1].length + shift;
        if (raw > 6) clamped = true;
        return '#'.repeat(Math.min(6, Math.max(1, raw))) + m[2];
      });
      return { content: newLines.join('\n'), clamped };
    }

    // Preamble or headingless: inject filename-derived title at targetDepth.
    // Strip numeric prefix (e.g. '1.3.2 ') before deriving title
    const rawBase = this.basename(filePath).replace(/^[\d.]+\s+/, '').replace(/\.[^.]+$/, '');
    const title = rawBase.charAt(0).toUpperCase() + rawBase.slice(1);
    const titleDepth = Math.min(6, Math.max(1, targetDepth));
    let clamped = targetDepth > 6;
    const titleHeading = '#'.repeat(titleDepth) + ' ' + title;

    const firstIdx = lines.findIndex(l => /^#{1,6}\s/.test(l));
    if (firstIdx === -1) {
      // Headingless: prepend title only.
      return { content: titleHeading + '\n' + content, clamped };
    }

    // Has internal headings: shift them so first internal heading → targetDepth + 1.
    const firstLevel = lines[firstIdx].match(/^(#{1,6})\s/)![1].length;
    const internalShift = (targetDepth + 1) - firstLevel;
    const newLines = lines.map(line => {
      const m = line.match(/^(#{1,6})(\s.+)$/);
      if (!m) return line;
      const raw = m[1].length + internalShift;
      if (raw > 6) clamped = true;
      return '#'.repeat(Math.min(6, Math.max(1, raw))) + m[2];
    });
    return { content: titleHeading + '\n' + newLines.join('\n'), clamped };
  }

  /**
   * Shift section headings so the shallowest heading maps to embeddingDepth + 1.
   * If the computed shift is negative (shallowest already deeper than needed),
   * no shift is applied (silent floor clamp at 0).
   * Used for heading-anchored section embeds when normaliseHeadings is on.
   */
  private shiftSectionHeadings(section: string, embeddingDepth: number): string {
    const lines = section.split('\n');
    const levels = lines
      .filter(l => /^#{1,6}\s/.test(l))
      .map(l => l.match(/^(#{1,6})/)![1].length);

    if (levels.length === 0) return section;

    const shallowest = Math.min(...levels);
    const shift = Math.max(0, embeddingDepth + 1 - shallowest);
    if (shift === 0) return section;

    return lines.map(line => {
      const m = line.match(/^(#{1,6})(\s.+)$/);
      if (!m) return line;
      return '#'.repeat(Math.min(6, m[1].length + shift)) + m[2];
    }).join('\n');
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
  private isEffectivelyHeadingFirst(filePath: string, visited: Set<string> = new Set()): boolean {
    if (!this.files.has(filePath)) return false;
    if (visited.has(filePath)) return false;

    const raw = this.files.get(filePath)!;
    const firstNonEmpty = raw.split('\n').find(l => l.trim() !== '');
    if (firstNonEmpty === undefined) return false;
    if (/^#{1,6}\s/.test(firstNonEmpty)) return true;

    // Not heading-first on its own — check if it is a pass-through.
    const trimmed = raw.trim();
    const wikiM = trimmed.match(/^!\[\[([^\]|#]+)(?:#([^\]|]*))?(?:\|[^\]]*)?\]\]$/s);
    const mdM   = trimmed.match(/^!\[[^\]]*\]\(([^)#]+\.md)(?:#([^)]*))?\)$/s);

    if (!wikiM && !mdM) return false;

    const targetRaw  = wikiM ? wikiM[1].trim() : mdM![1].trim();
    const hasAnchor  = wikiM ? wikiM[2] != null : mdM![2] != null;

    if (hasAnchor) return true; // anchor embed is trivially heading-first

    const resolved = this.resolve(targetRaw, filePath);
    if (resolved.missing || !this.isMarkdownPath(resolved.path)) return false;

    visited.add(filePath);
    return this.isEffectivelyHeadingFirst(resolved.path, visited);
  }

  private processWikiEmbeds(content: string, currentFile: string, effectiveDepth = 0, getLastOrigHdg: () => number = () => 0): string {
    return content.replace(/!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_m, rawLink, display, offset, source) => {
      const link = rawLink.trim();
      const resolved = this.resolve(link, currentFile);
      if (resolved.missing) {
        const line = source.slice(0, offset).split('\n').length;
        const message = `Missing include`;
        this.warnings.push(`Warning: ${message}`);
        this.warningDetails.push({ message, link, file: currentFile, line });
        return `\n<!-- Warning: Missing include -->\n`;
      }
      if (this.isMarkdownPath(resolved.path)) {
        if (resolved.anchor !== null) {
          // Heading-anchored embed: process the whole file without auto-heading so
          // original headings are preserved, then slice out only the matching section.
          const processed = this.processMarkdown(resolved.path, false);
          let section = this.extractSection(processed, resolved.anchor);
          if (section === null) {
            const lineNum = (source as string).slice(0, offset as number).split('\n').length;
            const anchorRef = `${resolved.path}#${resolved.anchor}`;
            const message = `Missing heading anchor: ${anchorRef}`;
            this.warnings.push(`Warning: ${message}`);
            this.warningDetails.push({ message, link: anchorRef, file: currentFile, line: lineNum });
            return `\n<!-- Warning: ${message} -->\n`;
          }
          if (this.options.normaliseHeadings) {
            section = this.shiftSectionHeadings(section, effectiveDepth);
          }
          return `\n${section}\n`;
        }
        const lastOrigHdg = getLastOrigHdg();
        return this.processMarkdown(resolved.path, true, effectiveDepth, lastOrigHdg);
      }
      const alt = display ? display.trim() : '';
      return this.assetTag(resolved.path, alt);
    });
  }

  /**
   * Given fully-processed markdown content (which may contain provenance sentinels)
   * and a heading anchor string, extract the lines from the matching heading up to
   * (but not including) the next heading of equal or higher level.
   *
   * Heading text matching is case-insensitive. Returns null when no heading matches.
   */
  private extractSection(content: string, anchor: string): string | null {
    const lines = content.split('\n');
    const normalizedAnchor = anchor.toLowerCase().trim();

    let startIdx = -1;
    let targetLevel = 0;

    for (let i = 0; i < lines.length; i++) {
      // Ignore provenance sentinel comment lines
      if (/<!-- __v[se]__:[^\s>]+ -->/.test(lines[i])) continue;

      const headingMatch = lines[i].match(/^(#{1,6})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = headingMatch[2].trim().toLowerCase();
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

  private processMarkdownEmbeds(content: string, currentFile: string, effectiveDepth = 0, getLastOrigHdg: () => number = () => 0): string {
    return content.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt, rawPath, offset, source) => {
      // Already-processed asset references (e.g. assets/shared.png from a prior embed pass) — pass through
      // without re-resolving, so the same source is not re-registered by the magic basename search.
      if (/^(?:\.\.\/|\.\/)?assets\//.test(rawPath)) {
        return _m;
      }
      const resolved = this.resolve(rawPath, currentFile);
      if (resolved.missing) {
        if (this.usedAssetNames.has(this.basename(rawPath))) {
          return _m;
        }
        const line = source.slice(0, offset).split('\n').length;
        const message = `Missing asset`;
        this.warnings.push(`Warning: ${message}`);
        this.warningDetails.push({ message, link: rawPath, file: currentFile, line });
        return `<!-- Warning: Missing asset -->`;
      }
      if (this.isMarkdownPath(resolved.path)) {
        if (resolved.anchor !== null) {
          // Heading-anchored embed: extract only the matching section.
          const processed = this.processMarkdown(resolved.path, false);
          let section = this.extractSection(processed, resolved.anchor);
          if (section === null) {
            const lineNum = (source as string).slice(0, offset as number).split('\n').length;
            const anchorRef = `${resolved.path}#${resolved.anchor}`;
            const message = `Missing heading anchor: ${anchorRef}`;
            this.warnings.push(`Warning: ${message}`);
            this.warningDetails.push({ message, link: anchorRef, file: currentFile, line: lineNum });
            return `\n<!-- Warning: ${message} -->\n`;
          }
          if (this.options.normaliseHeadings) {
            section = this.shiftSectionHeadings(section, effectiveDepth);
          }
          return `\n${section}\n`;
        }
        const lastOrigHdg = getLastOrigHdg();
        return this.processMarkdown(resolved.path, true, effectiveDepth, lastOrigHdg);
      }
      return this.assetTag(resolved.path, alt);
    });
  }

  private sanitizeOutput(content: string): string {
    const portable = (target: string) =>
      target.startsWith('#') || target.startsWith('assets/') || /^https?:\/\//i.test(target) || target.startsWith('mailto:');
    let result = content.replace(/<a\s+href="([^"]+)"/g, (_m, target, offset, source) => {
      const clean = target.trim();
      if (portable(clean)) return _m;
      const message = 'Invalid output link';
      this.warnings.push(`Warning: ${message}`);
      const loc = this.findSourceLocation(source as string, offset as number);
      this.warningDetails.push({ message, link: clean, file: loc.file, line: loc.line });
      return '<!-- Warning: Invalid output link -->';
    });
    result = result.replace(/(?<!!)\[([^\]]*)\]\(([^)]+)\)/g, (_m, text, target, offset, source) => {
      const clean = target.trim().replace(/^<|>$/g, '');
      if (portable(clean)) return _m;
      const message = 'Invalid markdown link';
      this.warnings.push(`Warning: ${message}`);
      const loc = this.findSourceLocation(source as string, offset as number);
      this.warningDetails.push({ message, link: clean, file: loc.file, line: loc.line });
      return `<!-- Warning: ${message} -->`;
    });
    return result;
  }


  private convertLinks(content: string): string {
    // Convert wiki-style non-embed links.
    content = content.replace(/(?<!!)\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_m, rawLink, display, offset, source) => {
      const resolved = this.resolve(rawLink.trim(), '');
      if (resolved.missing) {
        const loc = this.findSourceLocation(source as string, offset as number);
        const message = `Missing wiki link`;
        this.warnings.push(`Warning: ${message}`);
        this.warningDetails.push({ message, link: rawLink.trim(), file: loc.file, line: loc.line });
        return `<!-- Warning: ${message} -->`;
      }
      if (!this.isMarkdownPath(resolved.path)) {
        return `[[${rawLink.trim()}]]`;
      }
      // US-8.3: if the target file exists in the vault but was never embedded in
      // the compiled output, replace with a warning comment instead of a broken anchor.
      if (!this.headingMap.has(resolved.path)) {
        const loc = this.findSourceLocation(source as string, offset as number);
        const label = rawLink.trim();
        const message = `link target '${label}' not embedded in compiled output`;
        this.warnings.push(`Warning: ${message}`);
        this.warningDetails.push({ message, link: label, file: loc.file, line: loc.line });
        return `<!-- Warning: link target '${label}' not embedded in compiled output -->`;
      }
      const label = display ? display.trim() : this.headingMap.get(resolved.path) || this.basename(resolved.path);
      const slug = slugify(this.headingMap.get(resolved.path) || this.basename(resolved.path));
      return `[${label}](#${slug})`;
    });

    // Convert markdown-style non-image links.
    content = content.replace(/(?<!!)\[([^\]]*)\]\(([^)]+)\)/g, (_m, text, rawPath, offset, source) => {
      // Pass through external URLs, anchor-only links, and mailto: unchanged.
      if (/^https?:\/\//i.test(rawPath) || rawPath.startsWith('mailto:') || rawPath.startsWith('#')) {
        return _m;
      }

      const resolved = this.resolve(rawPath, '');
      if (resolved.missing) {
        if (this.isMarkdownPath(rawPath)) {
          const loc = this.findSourceLocation(source as string, offset as number);
          const message = `Missing markdown link`;
          this.warnings.push(`Warning: ${message}`);
          this.warningDetails.push({ message, link: rawPath, file: loc.file, line: loc.line });
          return `<!-- Warning: ${message} -->`;
        }
        // Generated or existing asset references should not be reported as
        // missing source files.
        if (/^(?:\.\.\/|\.\/)assets\//.test(rawPath) || this.usedAssetNames.has(this.basename(rawPath))) {
          return _m;
        }
        // Asset download link.
        const asset = this.sourceToAsset.get(resolved.path);
        if (asset) {
          return `[${text || this.basename(resolved.path)}](${asset})`;
        }
        const loc = this.findSourceLocation(source as string, offset as number);
        const message = `Missing asset link`;
        this.warnings.push(`Warning: ${message}`);
        this.warningDetails.push({ message, link: rawPath, file: loc.file, line: loc.line });
        return `<!-- Warning: ${message} -->`;
      }
      if (this.isMarkdownPath(resolved.path)) {
        const label = text || this.headingMap.get(resolved.path) || titleFromFilename(this.basename(resolved.path));
        const slug = slugify(this.headingMap.get(resolved.path) || titleFromFilename(this.basename(resolved.path)));
        return `[${label}](#${slug})`;
      }
      // For non-markdown assets: ensure registered, then return a portable link.
      // Call assetTag for its side-effect of registering the asset (if not already done).
      this.assetTag(resolved.path, text || this.basename(resolved.path));
      const assetRef = this.sourceToAsset.get(resolved.path)!;
      return `[${text || this.basename(resolved.path)}](${encodeAssetPath(assetRef)})`;
    });

    return content;
  }

}

function splitExtensionForUnique(name: string): { stem: string; ext: string } {
  const match = name.match(/^(.*)(\.[^.]+)$/);
  if (!match) {
    return { stem: name, ext: '' };
  }
  return { stem: match[1], ext: match[2] };
}
