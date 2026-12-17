#!/usr/bin/env node
// يولّد أيقونات PWA (PNG) بدون اعتماديات: node tools/make-icons.js
// الشكل: خلفية داكنة بتدرج + دبوس خريطة. المحتوى داخل المنطقة الآمنة (maskable).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c, crc = ~0;
  for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return ~crc >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
function render(size) {
  const px = Buffer.alloc(size * size * 4), SS = 3;
  const inTri = (x, y, a, b, c) => {
    const s = (p1, p2, p3) => (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1]);
    const d1 = s([x, y], a, b), d2 = s([x, y], b, c), d3 = s([x, y], c, a);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let acc = [0, 0, 0];
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const x = (i + (sx + 0.5) / SS) / size, y = (j + (sy + 0.5) / SS) / size;
      let col = mix([16, 24, 48], [8, 11, 24], y);                    // خلفية
      const cx = 0.5, cy = 0.42, r = 0.2;                              // رأس الدبوس
      const pin = Math.hypot(x - cx, y - cy) <= r || inTri(x, y, [cx - r * 0.94, cy + r * 0.34], [cx + r * 0.94, cy + r * 0.34], [cx, 0.76]);
      if (pin) col = mix([26, 115, 232], [94, 194, 255], (y - 0.2) / 0.56);
      if (Math.hypot(x - cx, y - cy) <= 0.085) col = [255, 255, 255]; // ثقب الدبوس
      acc = acc.map((v, k) => v + col[k]);
    }
    const o = (j * size + i) * 4;
    px[o] = acc[0] / (SS * SS); px[o + 1] = acc[1] / (SS * SS); px[o + 2] = acc[2] / (SS * SS); px[o + 3] = 255;
  }
  return px;
}

const out = path.join(__dirname, '..', 'assets', 'icons');
fs.mkdirSync(out, { recursive: true });
[192, 512].forEach((s) => { fs.writeFileSync(path.join(out, `icon-${s}.png`), png(s, render(s))); console.log('assets/icons/icon-' + s + '.png'); });
