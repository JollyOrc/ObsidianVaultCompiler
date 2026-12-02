/**
 * release-lib.mjs — the pure parts of `release.mjs` (US-7.6, #141).
 *
 * Kept apart from `release.mjs`, which acts on import, so that the tests can
 * call them without writing a release (`tests/tooling/us-7.6-release.test.ts`).
 */

/**
 * The fixed date and time of every zip entry: 1980-01-01 00:00, the first
 * DOS date. A clock in the zip would give other bytes on each run.
 */
const DOS_DATE = (0 << 9) | (1 << 5) | 1;
const DOS_TIME = 0;

/**
 * US-7.6 | AC-3: A released version is never rebuilt.
 *
 * Returns the refusal line for `zipPath` when it already `exists`, else null.
 * The caller prints the line to stderr, exits 1 and writes nothing.
 */
export function releaseRefusal(zipPath, exists) {
  return exists
    ? `release: ${zipPath} exists; a released version is never rebuilt`
    : null;
}

/**
 * US-7.6 | AC-3: The zip is the same bytes for the same files.
 *
 * Builds a zip archive of `entries` ({name, data: Buffer}) in the given
 * order, stored uncompressed, every entry dated 1980-01-01 00:00. Assumes
 * fewer than 65,536 entries and each file under 4 GiB (no ZIP64).
 */
export function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const {name, data} of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const size = data.length;

    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(size, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    nameBytes.copy(local, 30);

    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(size, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    // extra, comment, disk, internal and external attributes stay 0
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);

    locals.push(local, data);
    centrals.push(central);
    offset += local.length + size;
  }

  const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, ...centrals, end]);
}

let crcTable = null;

/**
 * US-7.6 | AC-3: CRC-32 (IEEE 802.3) of `buf`, as the zip format wants it.
 */
function crc32(buf) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[i] = c;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
