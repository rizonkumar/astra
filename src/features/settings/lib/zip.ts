/**
 * A minimal ZIP writer (stored, no compression) for exporting projects in the
 * browser without a dependency. Enough for source text; not for huge archives.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (bytes: Uint8Array) => {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

export interface ZipEntry {
  path: string;
  data: Uint8Array;
}

const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_RECORD_SIGNATURE = 0x06054b50;
const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const END_RECORD_SIZE = 22;
const VERSION_NEEDED = 20;
const UTF8_NAME_FLAG = 0x0800;
const MAX_ENTRIES = 0xffff;
const MAX_UINT32 = 0xffffffff;
const MAX_UINT16 = 0xffff;

/**
 * Whether `path` is a safe relative archive path: no empty, `.` or `..`
 * segments, no leading slash, no backslashes, no control characters.
 */
export const isSafeZipPath = (path: string) => {
  if (!path || path.startsWith("/") || path.includes("\\")) return false;
  if (/[\u0000-\u001f\u007f]/.test(path)) return false;
  return path
    .split("/")
    .every((segment) => segment !== "" && segment !== "." && segment !== "..");
};

export const createZip = (entries: ZipEntry[]): Blob => {
  if (entries.length > MAX_ENTRIES) {
    throw new Error("Too many files for a zip archive");
  }
  const encoder = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  for (const entry of entries) {
    if (!isSafeZipPath(entry.path)) {
      throw new Error(`Unsafe path in zip: ${entry.path}`);
    }
    const name = encoder.encode(entry.path);
    if (name.length > MAX_UINT16) {
      throw new Error(
        `Path is too long for a zip: ${entry.path.slice(0, 80)}…`,
      );
    }
    const crc = crc32(entry.data);
    const size = entry.data.length;

    const local = new DataView(new ArrayBuffer(LOCAL_HEADER_SIZE));
    local.setUint32(0, LOCAL_HEADER_SIGNATURE, true);
    local.setUint16(4, VERSION_NEEDED, true);
    local.setUint16(6, UTF8_NAME_FLAG, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    parts.push(
      new Uint8Array(local.buffer),
      name as Uint8Array<ArrayBuffer>,
      entry.data as Uint8Array<ArrayBuffer>,
    );

    const header = new DataView(new ArrayBuffer(CENTRAL_HEADER_SIZE));
    header.setUint32(0, CENTRAL_HEADER_SIGNATURE, true);
    header.setUint16(4, VERSION_NEEDED, true);
    header.setUint16(6, VERSION_NEEDED, true);
    header.setUint16(8, UTF8_NAME_FLAG, true);
    header.setUint32(16, crc, true);
    header.setUint32(20, size, true);
    header.setUint32(24, size, true);
    header.setUint16(28, name.length, true);
    header.setUint32(42, offset, true);
    central.push(
      new Uint8Array(header.buffer),
      name as Uint8Array<ArrayBuffer>,
    );

    offset += LOCAL_HEADER_SIZE + name.length + size;
    if (offset > MAX_UINT32) throw new Error("Archive is too large for a zip");
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  if (offset + centralSize > MAX_UINT32) {
    throw new Error("Archive is too large for a zip");
  }
  const end = new DataView(new ArrayBuffer(END_RECORD_SIZE));
  end.setUint32(0, END_RECORD_SIGNATURE, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], {
    type: "application/zip",
  });
};
