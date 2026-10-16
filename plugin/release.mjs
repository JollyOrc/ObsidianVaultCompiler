/**
 * release.mjs — Post-build release packager
 *
 * Creates releases/<plugin-id>-v<version>.zip containing the three files
 * an Obsidian vault needs to install this plugin:
 *   main.js  manifest.json  styles.css
 *
 * Then rewrites releases/RELEASES.md to list the last 5 releases,
 * each with a relative link to its zip.
 *
 * Usage (called automatically by `npm run build`):
 *   node release.mjs
 */

import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = resolve(__dirname, '..');         // repo root
const pluginDir = __dirname;                        // plugin/
const releasesDir = join(root, 'releases');

// ── helpers ──────────────────────────────────────────────────────────────────

function readJson(p) { return JSON.parse(readFileSync(p, 'utf8')); }

/** Very small ZIP writer — no dependencies needed. */
function buildZip(entries) {
  // entries: [{ name: string, data: Buffer }]
  // Returns a Buffer containing a valid ZIP file.

  const localHeaders = [];
  const centralHeaders = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const size = data.length;
    const date = dosDateTime(new Date());

    // local file header (signature 0x04034b50)
    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);  // sig
    local.writeUInt16LE(20, 4);           // version needed
    local.writeUInt16LE(0, 6);            // flags
    local.writeUInt16LE(0, 8);            // compression (stored)
    local.writeUInt32LE(date, 10);        // mod time+date
    local.writeUInt32LE(crc, 14);         // crc-32
    local.writeUInt32LE(size, 18);        // compressed size
    local.writeUInt32LE(size, 22);        // uncompressed size
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);           // extra field length
    nameBytes.copy(local, 30);

    localHeaders.push({ local, data, nameBytes, crc, size, date, offset });
    offset += local.length + size;
  }

  for (const e of localHeaders) {
    // central directory header (signature 0x02014b50)
    const cd = Buffer.alloc(46 + e.nameBytes.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);  cd.writeUInt16LE(20, 6);  // versions
    cd.writeUInt16LE(0, 8);   // flags
    cd.writeUInt16LE(0, 10);  // compression
    cd.writeUInt32LE(e.date, 12);
    cd.writeUInt32LE(e.crc, 16);
    cd.writeUInt32LE(e.size, 20);  cd.writeUInt32LE(e.size, 24);
    cd.writeUInt16LE(e.nameBytes.length, 28);
    cd.writeUInt16LE(0, 30);  cd.writeUInt16LE(0, 32);  // extra, comment
    cd.writeUInt16LE(0, 34);  cd.writeUInt16LE(0, 36);  // disk, attrs
    cd.writeUInt32LE(0, 38);  // ext attrs
    cd.writeUInt32LE(e.offset, 42); // local header offset
    e.nameBytes.copy(cd, 46);
    centralHeaders.push(cd);
  }

  const centralOffset = offset;
  const centralSize   = centralHeaders.reduce((s, b) => s + b.length, 0);

  // end of central directory
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(localHeaders.length, 8);
  eocd.writeUInt16LE(localHeaders.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(centralOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([
    ...localHeaders.flatMap(e => [e.local, e.data]),
    ...centralHeaders,
    eocd,
  ]);
}

function dosDateTime(d) {
  const time = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() >> 1) & 0x1f);
  const date = (((d.getFullYear() - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f);
  return (date << 16) | time;
}

function crc32(buf) {
  let crc = 0xffffffff;
  if (!crc32.table) {
    crc32.table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      crc32.table[i] = c;
    }
  }
  for (let i = 0; i < buf.length; i++) crc = crc32.table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// ── main ─────────────────────────────────────────────────────────────────────

const manifest  = readJson(join(pluginDir, 'manifest.json'));
const { id, version } = manifest;

const zipName = `${id}-v${version}.zip`;
const zipPath = join(releasesDir, zipName);

mkdirSync(releasesDir, { recursive: true });

// Files to bundle (must all be present after a production build)
const entries = ['main.js', 'manifest.json', 'styles.css']
  .filter(f => existsSync(join(pluginDir, f)))
  .map(f => ({ name: f, data: readFileSync(join(pluginDir, f)) }));

const zip = buildZip(entries);
writeFileSync(zipPath, zip);
console.log(`  📦 ${zipPath}`);

// ── RELEASES.md ───────────────────────────────────────────────────────────────

// Read all version keys from versions.json, sorted descending
const versions = Object.keys(readJson(join(pluginDir, 'versions.json')))
  .filter(v => v !== '0.4.2')          // skip pre-public versions if desired
  .sort((a, b) => {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) { if (pa[i] !== pb[i]) return pb[i] - pa[i]; }
    return 0;
  })
  .slice(0, 5);

const rows = versions.map(v => {
  const zName = `${id}-v${v}.zip`;
  const zPath = join(releasesDir, zName);
  const link  = existsSync(zPath) ? `[⬇ Download](${zName})` : '*(no zip)*';
  return `| v${v} | ${link} |`;
});

const md = `# Releases

Last 5 releases of **${manifest.name}**.

| Version | Download |
|---------|----------|
${rows.join('\n')}

## Installation

1. Download the zip for the version you want.
2. Extract it into your vault's \`.obsidian/plugins/${id}/\` directory.
3. In Obsidian, open **Settings → Community Plugins** and enable **${manifest.name}**.
`;

writeFileSync(join(releasesDir, 'RELEASES.md'), md);
console.log(`  📋 releases/RELEASES.md updated`);
