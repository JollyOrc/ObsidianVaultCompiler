export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9.-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function splitExtension(name: string): { stem: string; ext: string } {
  const match = name.match(/^(.*)(\.[^.]+)$/);
  if (!match) {
    return { stem: name, ext: '' };
  }
  return { stem: match[1], ext: match[2] };
}

export function titleFromFilename(filename: string): string {
  return filename.replace(/\.[^.]+$/, '');
}

export function headingLevel(filename: string): number {
  const base = filename.replace(/\.[^.]+$/, '');
  const numeric = base.match(/^([\d.]+)\s/)?.[1] ?? base.match(/^([\d.]+)$/)?.[1];
  if (!numeric) {
    return 2;
  }
  const normalized = numeric.replace(/\.0+$/, '');
  const dots = (normalized.match(/\./g) || []).length;
  return Math.min(dots + 1, 6);
}

export function startsWithHeading(text: string): boolean {
  return /^\s*#{1,6}\s/.test(text);
}

export function stripLeadingHeading(text: string): string {
  return text.replace(/^\s*#{1,6}\s[^\n]*\n?/, '');
}

export function isMarkdownFilename(name: string): boolean {
  return /\.(md|markdown)$/i.test(name);
}

export function isAssetFilename(name: string): boolean {
  return !isMarkdownFilename(name);
}

export function encodeAssetPath(path: string): string {
  return path
    .split('/')
    .map(part => encodeURIComponent(part))
    .join('/');
}

export function normalizeAssetFilename(name: string): string {
  const lower = name.toLowerCase();
  const dotIndex = lower.lastIndexOf('.');
  const stem = dotIndex > 0 ? lower.slice(0, dotIndex) : lower;
  const ext = dotIndex > 0 ? lower.slice(dotIndex) : '';
  const safeStem = stem.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `${safeStem || 'asset'}${ext}`;
}

export function computeContentHash(content: string): string {
  // Lightweight deterministic hash for environments without Node crypto.
  let hash = 0;
  const normalized = content.trim().replace(/\r\n/g, '\n');
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash << 5) - hash + normalized.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(16);
}
