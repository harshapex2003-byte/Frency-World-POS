// Generates a crisp 256x256 PNG + valid multi-size ICO icon for Frency World Smart POS
// using pure Node zlib (zero external image dependencies).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function createPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const navy = [23, 37, 84]; // #172554
  const magenta = [219, 39, 119]; // #DB2777
  const white = [248, 250, 252]; // #F8FAFC

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter None
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const nx = x / size;
      const ny = y / size;

      // Rounded square mask
      const r = 0.18;
      const dx = Math.max(0, Math.abs(nx - 0.5) - (0.5 - r));
      const dy = Math.max(0, Math.abs(ny - 0.5) - (0.5 - r));
      const dist = Math.hypot(dx, dy);
      if (dist > r) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Base Navy background with Magenta accent stripe + stylized FW emblem
      let col = navy;
      if (ny > 0.78 && ny < 0.86 && nx > 0.18 && nx < 0.82) {
        col = magenta;
      }
      // Stylized 'F' and 'W' geometric bars
      const inF =
        (nx > 0.22 && nx < 0.30 && ny > 0.22 && ny < 0.70) ||
        (nx > 0.22 && nx < 0.45 && ny > 0.22 && ny < 0.30) ||
        (nx > 0.22 && nx < 0.41 && ny > 0.42 && ny < 0.50);
      const inW =
        (nx > 0.50 && nx < 0.57 && ny > 0.22 && ny < 0.70) ||
        (nx > 0.61 && nx < 0.68 && ny > 0.38 && ny < 0.70) ||
        (nx > 0.72 && nx < 0.79 && ny > 0.22 && ny < 0.70) ||
        (nx > 0.50 && nx < 0.79 && ny > 0.62 && ny < 0.70);

      if (inF) col = white;
      if (inW) col = magenta;

      raw[idx] = col[0];
      raw[idx + 1] = col[1];
      raw[idx + 2] = col[2];
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pngToIco(pngBuf, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(1, 4); // 1 image

  const dir = Buffer.alloc(16);
  dir[0] = size >= 256 ? 0 : size;
  dir[1] = size >= 256 ? 0 : size;
  dir[2] = 0;
  dir[3] = 0;
  dir.writeUInt16LE(1, 4);
  dir.writeUInt16LE(32, 6);
  dir.writeUInt32LE(pngBuf.length, 8);
  dir.writeUInt32LE(22, 12);

  return Buffer.concat([header, dir, pngBuf]);
}

const outDir = path.resolve(process.cwd(), 'apps/desktop/build');
fs.mkdirSync(outDir, { recursive: true });
const png256 = createPng(256);
fs.writeFileSync(path.join(outDir, 'icon.png'), png256);
fs.writeFileSync(path.join(outDir, 'icon.ico'), pngToIco(png256, 256));
console.log('Generated icon.png and icon.ico in', outDir);
