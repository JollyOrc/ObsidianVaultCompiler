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

export interface CompilerOptions {
  enableTextMapper: boolean;
  assetFolder: string;
  resolve?: (raw: string, currentFile: string) => string | null;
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
    const content = this.processMarkdown(root, false);
    const converted = this.convertLinks(content);
    return {
      content: converted,
      warnings: this.warnings,
      warningDetails: [...this.warningDetails],
      stats: { ...this.stats },
    };
  }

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
          anchor = split.slice(1).join('#');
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
    this.warnings.push(`Warning: Missing include: ${raw}`);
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

  private processMarkdown(path: string, autoHeading: boolean): string {
    if (!this.files.has(path)) {
      this.stats.missingReferences += 1;
      this.warnings.push(`Warning: Missing include: ${path}`);
      return `\n<!-- Warning: Missing include: ${path} -->\n`;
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
      content = content.replace(/```text-mapper\n([\s\S]*?)\n```/g, (_m, code) => {
        const alt = this.altForTextMapper(code);
        const hash = computeContentHash(code);
        const filename = `${hash}_0001.png`;
        const assetRef = `${this.options.assetFolder}/textmapper/${filename}`;
        return `![${alt}](${assetRef})`;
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
          if (!resolved.missing && this.isMarkdownPath(resolved.path)) {
            const indentation = prefix.match(/^\\s*/)?.[0] ?? '';
            return `${indentation}![[${wiki[1]}]]`;
          }
        }
        const md = rest.match(/^\[([^\]]*)\]\(([^)]+)\)$/);
        if (md) {
          const resolved = this.resolve(md[2], path);
          if (!resolved.missing && this.isMarkdownPath(resolved.path)) {
            const indentation = prefix.match(/^\\s*/)?.[0] ?? '';
            return `${indentation}![${md[1]}](${md[2]})`;
          }
        }
        return line;
      })
      .join('\n');

    // Process embedded assets and markdown.
    content = this.processWikiEmbeds(content, path);
    content = this.processMarkdownEmbeds(content, path);

    // Auto heading.
    if (autoHeading) {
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
    return content;
  }

  private processWikiEmbeds(content: string, currentFile: string): string {
    return content.replace(/!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_m, rawLink, display, offset, source) => {
      const link = rawLink.trim();
      const resolved = this.resolve(link, currentFile);
      if (resolved.missing) {
        const line = source.slice(0, offset).split('\n').length;
        const message = `Missing include: ${link}`;
        this.warnings.push(`Warning: ${message}`);
        this.warningDetails.push({ message, link, file: currentFile, line });
        return `\n<!-- Warning: ${message} -->\n`;
      }
      if (this.isMarkdownPath(resolved.path)) {
        return this.processMarkdown(resolved.path, true);
      }
      const alt = display ? display.trim() : '';
      return this.assetTag(resolved.path, alt);
    });
  }

  private processMarkdownEmbeds(content: string, currentFile: string): string {
    return content.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt, rawPath, offset, source) => {
      const resolved = this.resolve(rawPath, currentFile);
      if (resolved.missing) {
        if (/^(?:\.\.\/|\.\/)?assets\//.test(rawPath) || this.usedAssetNames.has(this.basename(rawPath))) {
          return _m;
        }
        const line = source.slice(0, offset).split('\n').length;
        const message = `Missing asset: ${rawPath}`;
        this.warnings.push(`Warning: ${message}`);
        this.warningDetails.push({ message, link: rawPath, file: currentFile, line });
        return `<!-- Warning: ${message} -->`;
      }
      if (this.isMarkdownPath(resolved.path)) {
        return this.processMarkdown(resolved.path, true);
      }
      return this.assetTag(resolved.path, alt);
    });
  }

  private altForTextMapper(code: string): string {
    const labeled = code.match(/\d{4}\s+\S+(?:\s+"([^"]+)")?/);
    if (labeled && labeled[1]) {
      return labeled[1];
    }
    const includeMatch = code.match(/include\s+(\S+)/);
    if (includeMatch) {
      return includeMatch[1].replace(/\.[^.]+$/, '') + ' Map';
    }
    return 'TextMapper Map';
  }

  private convertLinks(content: string): string {
    // Convert wiki-style non-embed links.
    content = content.replace(/(?<!!)\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_m, rawLink, display, offset, source) => {
      const resolved = this.resolve(rawLink.trim(), '');
      if (resolved.missing) {
        const line = source.slice(0, offset).split('\n').length;
        const message = `Missing include: ${rawLink.trim()}`;
        this.warnings.push(`Warning: ${message}`);
        this.warningDetails.push({ message, link: rawLink.trim(), file: 'compiled-output', line });
      }
      if (resolved.missing || !this.isMarkdownPath(resolved.path)) {
        return `[[${rawLink.trim()}]]`;
      }
      const label = display ? display.trim() : this.headingMap.get(resolved.path) || this.basename(resolved.path);
      const slug = slugify(this.headingMap.get(resolved.path) || this.basename(resolved.path));
      return `[${label}](#${slug})`;
    });

    // Convert markdown-style non-image links.
    content = content.replace(/(?<!!)\[([^\]]*)\]\(([^)]+)\)/g, (_m, text, rawPath, offset, source) => {
      const resolved = this.resolve(rawPath, '');
      if (resolved.missing) {
        if (this.isMarkdownPath(rawPath)) {
          const line = source.slice(0, offset).split('\n').length;
          const message = `Missing: ${rawPath}`;
          this.warnings.push(`Warning: ${message}`);
          this.warningDetails.push({ message, link: rawPath, file: 'compiled-output', line });
          return `<!-- Missing: ${rawPath} -->`;
        }
        // Generated or existing asset references should not be reported as
        // missing source files.
        if (/^(?:\.\.\/|\.\/)?assets\//.test(rawPath) || this.usedAssetNames.has(this.basename(rawPath))) {
          return _m;
        }
        // Asset download link.
        const asset = this.sourceToAsset.get(resolved.path);
        if (asset) {
          return `[${text || this.basename(resolved.path)}](${asset})`;
        }
        return _m;
      }
      if (this.isMarkdownPath(resolved.path)) {
        const label = text || this.headingMap.get(resolved.path) || this.basename(resolved.path);
        const slug = slugify(this.headingMap.get(resolved.path) || this.basename(resolved.path));
        return `[${label}](#${slug})`;
      }
      const asset = this.sourceToAsset.get(resolved.path) || this.assetTag(resolved.path, text);
      // assetTag may include tag; for running text return link.
      const rawAssetPath = asset.match(/\(([^)]+)\)/)?.[1] || resolved.path;
      return `[${text || this.basename(resolved.path)}](${encodeAssetPath(rawAssetPath)})`;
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
