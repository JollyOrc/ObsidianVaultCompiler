export function slugify(text: string): string {
  // Decompose accented characters (è → e + combining grave) then strip diacritics
  // so that non-ASCII input produces a meaningful, non-empty slug.
  const slug = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9.-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  // Guard: never return an empty string (fuzz requirement).
  return slug || '_';
}

export function splitExtension(name: string): { stem: string; ext: string } {
  const match = name.match(/^(.*)(\.[^.]+)$/);
  if (!match) {
    return { stem: name, ext: '' };
  }
  return { stem: match[1], ext: match[2] };
}

// Words that stay lowercase in title case unless they are the first word.
const TITLE_LOWERCASE = new Set([
  'a', 'an', 'the', 'and', 'but', 'or', 'nor', 'for',
  'at', 'by', 'in', 'of', 'on', 'to', 'up', 'as', 'is', 'it',
]);

export function titleFromFilename(filename: string): string {
  const base = filename.replace(/\.[^.]+$/, '').replace(/-/g, ' ');
  return base.split(/\s+/).map((word, i) => {
    if (!word) return word;
    // First word is always capitalised.
    if (i === 0) return word.charAt(0).toUpperCase() + word.slice(1);
    // Small conjunctions / prepositions / articles stay lowercase.
    if (TITLE_LOWERCASE.has(word.toLowerCase())) return word.toLowerCase();
    return word.charAt(0).toUpperCase() + word.slice(1);
  }).join(' ');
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
