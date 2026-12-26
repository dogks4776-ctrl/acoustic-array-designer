// 圧縮なしのZIP(複数のSTLを1回の保存で渡すため)
const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function zip(files) {
  const chunks = [], central = [];
  let offset = 0;
  for (const { name, data } of files) {
    const bytes = new Uint8Array(data), id = new TextEncoder().encode(name), crc = crc32(bytes);
    const head = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x800, 2], [12, 0x21, 2], [14, crc, 4], [18, bytes.length, 4], [22, bytes.length, 4], [26, id.length, 2]]
      .forEach(([o, v, n]) => head[n === 4 ? 'setUint32' : 'setUint16'](o, v, true));
    const dir = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x800, 2], [14, 0x21, 2], [16, crc, 4], [20, bytes.length, 4], [24, bytes.length, 4], [28, id.length, 2], [42, offset, 4]]
      .forEach(([o, v, n]) => dir[n === 4 ? 'setUint32' : 'setUint16'](o, v, true));
    chunks.push(head.buffer, id, bytes);
    central.push(dir.buffer, id);
    offset += 30 + id.length + bytes.length;
  }
  const size = central.reduce((t, c) => t + c.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, end.buffer], { type: 'application/zip' });
}
