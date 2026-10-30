import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

// Read the central directory, including entries whose local header uses a data descriptor.
export function readJar(path) {
  const bytes = readFileSync(path);
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || bytes.readUInt32LE(end) !== 0x06054b50) throw Error(`Invalid ZIP: ${path}`);
  const count = bytes.readUInt16LE(end + 10);
  if (count === 65535) throw Error('ZIP64 is not supported');
  let pos = bytes.readUInt32LE(end + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (bytes.readUInt32LE(pos) !== 0x02014b50) throw Error('Invalid central directory');
    const method = bytes.readUInt16LE(pos + 10);
    const size = bytes.readUInt32LE(pos + 20);
    const nameLength = bytes.readUInt16LE(pos + 28);
    const name = bytes.toString('utf8', pos + 46, pos + 46 + nameLength);
    const local = bytes.readUInt32LE(pos + 42);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    if (!name.endsWith('/')) {
      if (entries.has(name)) throw Error(`Duplicate ZIP entry: ${name}`);
      if (![0, 8].includes(method)) throw Error(`Unsupported ZIP compression: ${method}`);
      const data = bytes.subarray(start, start + size);
      entries.set(name, () => method === 8 ? inflateRawSync(data) : data);
    }
    pos += 46 + nameLength + bytes.readUInt16LE(pos + 30) + bytes.readUInt16LE(pos + 32);
  }
  return entries;
}
