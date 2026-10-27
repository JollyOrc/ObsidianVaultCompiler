/* eslint-disable @typescript-eslint/no-explicit-any */
import { parseFile, renderFile } from 'text-mapper';
import defaultTxt from '../resources/default.txt';
import gnomeylandTxt from '../resources/gnomeyland.txt';
import apocalypseTxt from '../resources/apocalypse.txt';
import travellerTxt from '../resources/traveller.txt';

export interface TextMapperRenderContext {
  app: any;
  resourceDir: string;
}

const RESOURCE_FILES: Record<string, string> = {
  'default.txt': defaultTxt,
  'gnomeyland.txt': gnomeylandTxt,
  'apocalypse.txt': apocalypseTxt,
  'traveller.txt': travellerTxt,
};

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

export function isDesktopRuntime(): boolean {
  return typeof (window as any).require === 'function';
}

export async function renderTextMapperBlock(
  app: any,
  code: string,
  destinationPath: string
): Promise<void> {
  if (!isDesktopRuntime()) {
    throw new Error('TextMapper rendering requires the desktop runtime');
  }

  const requireFn = (window as any).require;
  const fs = requireFn('fs');
  const os = requireFn('os');
  const path = requireFn('path');
  const tmpDir = os.tmpdir();
  const hash = simpleHash(code);
  const codePath = path.join(tmpDir, `vault-compiler-${hash}.txt`);
  const svgPath = path.join(tmpDir, `vault-compiler-${hash}.svg`);

  // Ensure bundled resources are available under a temp include directory.
  const resourceDir = path.join(tmpDir, `vault-compiler-resources-${hash}`);
  fs.mkdirSync(resourceDir, { recursive: true });
  Object.entries(RESOURCE_FILES).forEach(([name, content]) => {
    fs.writeFileSync(path.join(resourceDir, name), content, 'utf8');
  });

  // Obsidian's installed text-mapper resources, when present, are preferred.
  const obsidianResourceDirs = [
    `${app.vault.configDir}/plugins/obsidian-text-mapper`,
  ];
  const searchPath = [resourceDir, ...obsidianResourceDirs];

  fs.writeFileSync(codePath, code, 'utf8');
  const map = (parseFile as any)(codePath, searchPath);
  (renderFile as any)(map, svgPath);
  const svg = fs.readFileSync(svgPath, 'utf8');

  const { width, height } = computePngDimensions(...Object.values(parseSvgDimensions(svg)) as [number, number]);
  await writePngFromSvg(app, svg, destinationPath, width, height);

  try { fs.unlinkSync(codePath); } catch { /* ignore */ }
  try { fs.unlinkSync(svgPath); } catch { /* ignore */ }
}

function simpleHash(content: string): string {
  let hash = 0;
  const normalized = content.trim().replace(/\r\n/g, '\n');
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash << 5) - hash + normalized.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(16);
}

async function writePngFromSvg(app: any, svg: string, destinationPath: string, width = 1024, height = 1024): Promise<void> {
  const bytes = await svgToPngBytes(svg, width, height);
  const existing = app.vault.getAbstractFileByPath(destinationPath);
  if (existing) return;
  await ensureFolder(app, destinationPath.split('/').slice(0, -1).join('/'));
  await app.vault.createBinary(destinationPath, bytes);
}

async function ensureFolder(app: any, path: string): Promise<void> {
  const parts = path.split('/').filter(Boolean);
  let current = '';
  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    const existing = app.vault.getAbstractFileByPath(current);
    if (!existing) {
      await app.vault.createFolder(current);
    }
  }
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
