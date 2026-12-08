import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

type Rgba = [number, number, number, number];
type Box = { x0: number; y0: number; x1: number; y1: number; r: number };
type Layer = { box: Box; color: (y: number) => Rgba };

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(size: number, pixels: Buffer): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) pixels.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function inside({ x0, y0, x1, y1, r }: Box, x: number, y: number): boolean {
  const qx = Math.max(x0 + r - x, 0, x - (x1 - r));
  const qy = Math.max(y0 + r - y, 0, y - (y1 - r));
  return qx * qx + qy * qy <= r * r;
}

function hex(value: string, alpha = 1): Rgba {
  const n = Number.parseInt(value.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

function mix(a: Rgba, b: Rgba, t: number): Rgba {
  return [0, 1, 2, 3].map(i => (a[i] ?? 0) + ((b[i] ?? 0) - (a[i] ?? 0)) * t) as Rgba;
}

function render(size: number, layers: readonly Layer[]): Buffer {
  const pixels = Buffer.alloc(size * size * 4);
  const samples = 4;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let [r, g, b, a] = [0, 0, 0, 0];
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const x = (px + (sx + 0.5) / samples) / size;
          const y = (py + (sy + 0.5) / samples) / size;
          let out: Rgba = [0, 0, 0, 0];
          for (const layer of layers) {
            if (!inside(layer.box, x, y)) continue;
            const c = layer.color(y);
            const alpha = c[3] + out[3] * (1 - c[3]);
            out = alpha === 0 ? out : [
              (c[0] * c[3] + out[0] * out[3] * (1 - c[3])) / alpha,
              (c[1] * c[3] + out[1] * out[3] * (1 - c[3])) / alpha,
              (c[2] * c[3] + out[2] * out[3] * (1 - c[3])) / alpha,
              alpha,
            ];
          }
          r += out[0] * out[3];
          g += out[1] * out[3];
          b += out[2] * out[3];
          a += out[3];
        }
      }
      const i = (py * size + px) * 4;
      pixels[i] = a === 0 ? 0 : Math.round(r / a);
      pixels[i + 1] = a === 0 ? 0 : Math.round(g / a);
      pixels[i + 2] = a === 0 ? 0 : Math.round(b / a);
      pixels[i + 3] = Math.round((a / (samples * samples)) * 255);
    }
  }
  return pixels;
}

// The glyph, in a unit square: water stepping down from left to right through two gates.
function glyph(water: Rgba, gate: Rgba, scale: (v: number) => number): Layer[] {
  const s = (x0: number, y0: number, x1: number, y1: number, r: number): Box => ({
    x0: scale(x0), y0: scale(y0), x1: scale(x1), y1: scale(y1), r: scale(r) - scale(0),
  });
  const flat = (c: Rgba) => () => c;
  return [
    { box: s(0.06, 0.38, 0.36, 0.86, 0.07), color: flat(water) },
    { box: s(0.36, 0.52, 0.64, 0.86, 0.0), color: flat(water) },
    { box: s(0.64, 0.66, 0.94, 0.86, 0.07), color: flat(water) },
    { box: s(0.3, 0.14, 0.42, 0.9, 0.06), color: flat(gate) },
    { box: s(0.58, 0.14, 0.7, 0.9, 0.06), color: flat(gate) },
  ];
}

const out = path.join(import.meta.dirname);
const top = hex('#0A84FF');
const bottom = hex('#5E5CE6');

const appIcon = render(1024, [
  { box: { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.9, r: 0.18 }, color: y => mix(top, bottom, (y - 0.1) / 0.8) },
  ...glyph(hex('#FFFFFF', 0.55), hex('#FFFFFF'), v => 0.25 + v * 0.5),
]);
fs.writeFileSync(path.join(out, 'icon-1024.png'), png(1024, appIcon));

for (const [name, size] of [['trayTemplate.png', 18], ['trayTemplate@2x.png', 36]] as const) {
  const tray = render(size, glyph(hex('#000000', 0.5), hex('#000000'), v => 0.04 + v * 0.92));
  fs.writeFileSync(path.join(out, name), png(size, tray));
}
