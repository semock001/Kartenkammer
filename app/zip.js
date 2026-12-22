/* Liest und schreibt ZIP-Dateien ohne Fremdbibliothek. Grenzen schützen vor ZIP-Bomben. */
const MAX_TOTAL = 24 * 1024 * 1024;
const MAX_FILES = 400;

export async function unzip(buffer) {
  const view = new DataView(buffer); const bytes = new Uint8Array(buffer);
  let end = -1;
  for (let i = bytes.length - 22; i >= 0 && i > bytes.length - 66000; i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('no-zip');
  const count = view.getUint16(end + 10, true);
  if (count > MAX_FILES) throw new Error('too-big');
  let pos = view.getUint32(end + 16, true);
  const files = {}; let total = 0;
  for (let i = 0; i < count; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) throw new Error('no-zip');
    const method = view.getUint16(pos + 10, true);
    const packed = view.getUint32(pos + 20, true); const size = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true); const extraLen = view.getUint16(pos + 30, true); const noteLen = view.getUint16(pos + 32, true);
    const local = view.getUint32(pos + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLen)).replace(/\\/g, '/');
    pos += 46 + nameLen + extraLen + noteLen;
    if (name.endsWith('/') || name.startsWith('__MACOSX')) continue;
    total += size;
    if (total > MAX_TOTAL) throw new Error('too-big');
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.slice(start, start + packed);
    if (method === 0) files[name] = data;
    else if (method === 8) files[name] = await inflate(data, size);
    else throw new Error('no-zip');
  }
  return files;
}
async function inflate(data, limit) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out = new Uint8Array(limit); let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (n + value.length > limit) { await reader.cancel(); throw new Error('too-big'); }
    out.set(value, n); n += value.length;
  }
  return out.subarray(0, n);
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (data) => { let c = 0xffffffff; for (const b of data) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** files: { name: Uint8Array | string } → Blob (ungepackt gespeichert). */
export function zip(files) {
  const parts = []; const dir = []; let offset = 0;
  for (const [name, raw] of Object.entries(files)) {
    const data = typeof raw === 'string' ? new TextEncoder().encode(raw) : raw; const label = new TextEncoder().encode(name);
    const head = (sig, central) => {
      const v = new DataView(new ArrayBuffer(central ? 46 : 30)); let p = 0;
      const u32 = (x) => { v.setUint32(p, x, true); p += 4; }; const u16 = (x) => { v.setUint16(p, x, true); p += 2; };
      u32(sig); if (central) u16(20); u16(20); u16(0x0800); u16(0); u16(0); u16(0x21); u32(crc(data)); u32(data.length); u32(data.length); u16(label.length); u16(0);
      if (central) { u16(0); u16(0); u16(0); u32(0); u32(offset); }
      return new Uint8Array(v.buffer);
    };
    dir.push(head(0x02014b50, true), label);
    const h1 = head(0x04034b50, false); parts.push(h1, label, data); offset += h1.length + label.length + data.length;
  }
  const size = dir.reduce((s, x) => s + x.length, 0); const n = Object.keys(files).length;
  const v = new DataView(new ArrayBuffer(22)); v.setUint32(0, 0x06054b50, true); v.setUint16(8, n, true); v.setUint16(10, n, true); v.setUint32(12, size, true); v.setUint32(16, offset, true);
  return new Blob([...parts, ...dir, v.buffer], { type: 'application/zip' });
}
