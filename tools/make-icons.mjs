// Generates the PNG app icons with no dependencies: node tools/make-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
mkdirSync(outDir, { recursive: true });

const BG = [0x25, 0x7d, 0xe0];
const FG = [0xff, 0xff, 0xff];

// Coverage of a pixel (0..1) by the icon shape, in unit coordinates (0..1).
// Three rising bars on a rounded square; `safe` shrinks the art for maskable icons.
function sample(u, v, { rounded, safe }) {
  const inBg = () => {
    if (!rounded) return true;
    const r = 0.22;
    const cx = Math.min(Math.max(u, r), 1 - r);
    const cy = Math.min(Math.max(v, r), 1 - r);
    return (u - cx) ** 2 + (v - cy) ** 2 <= r * r;
  };
  if (!inBg()) return null;
  const s = safe ? 0.62 : 0.78;
  const x = (u - 0.5) / s + 0.5;
  const y = (v - 0.5) / s + 0.5;
  const bars = [
    [0.16, 0.34, 0.56],
    [0.41, 0.59, 0.38],
    [0.66, 0.84, 0.18],
  ];
  const bottom = 0.82;
  for (const [x0, x1, top] of bars) {
    if (x >= x0 && x <= x1 && y >= top && y <= bottom) {
      // rounded top corners
      const r = 0.05;
      if (y < top + r) {
        const cx = Math.min(Math.max(x, x0 + r), x1 - r);
        if ((x - cx) ** 2 + (y - (top + r)) ** 2 > r * r) continue;
      }
      return FG;
    }
  }
  return BG;
}

function render(size, opts) {
  const SS = 4; // supersampling
  const px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sj = 0; sj < SS; sj++) {
        for (let si = 0; si < SS; si++) {
          const c = sample((i + (si + 0.5) / SS) / size, (j + (sj + 0.5) / SS) / size, opts);
          if (c) {
            r += c[0];
            g += c[1];
            b += c[2];
            a += 1;
          }
        }
      }
      const o = (j * size + i) * 4;
      const n = SS * SS;
      px[o] = a ? r / a : 0;
      px[o + 1] = a ? g / a : 0;
      px[o + 2] = a ? b / a : 0;
      px[o + 3] = (a / n) * 255;
    }
  }
  return png(size, px);
}

function png(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const files = {
  'icon-192.png': render(192, { rounded: true, safe: false }),
  'icon-512.png': render(512, { rounded: true, safe: false }),
  'icon-maskable-512.png': render(512, { rounded: false, safe: true }),
  'apple-touch-icon.png': render(180, { rounded: false, safe: false }),
};
for (const [name, buf] of Object.entries(files)) {
  writeFileSync(join(outDir, name), buf);
  console.log(`${name}  ${buf.length} bytes`);
}
