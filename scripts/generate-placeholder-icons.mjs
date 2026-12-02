// Writes the placeholder PWA icons for Peti Kas and Ronda (design C13, C14, DD-12):
//   apps/peti-kas/public/icons/icon-192.png, icon-512.png
//   apps/ronda/public/icons/icon-192.png, icon-512.png
// Run once with `node scripts/generate-placeholder-icons.mjs` (from any folder) and commit
// the output. Node built-ins only. No randomness and no clock reads, so every run paints the
// same pixels.

import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const SIZES = [192, 512];

// Marks are drawn on a 64-unit grid: 192 px is 3 px per unit and 512 px is 8 px per unit, so
// every straight edge lands on a pixel boundary at both sizes and stays crisp. Each mark sits
// on a full-bleed surface inside the maskable safe zone, a centered circle whose radius is 40%
// of the icon (25.6 units).
const GRID = 64;
const CENTER = GRID / 2;

// Each pixel averages an 8 x 8 grid of samples in linear light, which anti-aliases curves.
const SAMPLES_PER_AXIS = 8;

/** @param {string} hex `#RRGGBB` @returns {number[]} sRGB bytes */
function rgb(hex) {
  return [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
}

// Steering colors only (ui-craft surfaces and ink tables).
const SURFACE_PAPER = rgb('#F4EFE6');
const INK_CARBON = rgb('#1C1917');
const SURFACE_SLATE_IRON = rgb('#121417');
const INK_ALUMINUM = rgb('#D7DCE2');
const INK_RESURRECTING_DARK = rgb('#F59E0B');

/** True when `value` lies in the half-open band [band[0], band[1]). */
function within(value, band) {
  return value >= band[0] && value < band[1];
}

// Peti Kas: a carbon ruled ledger frame on paper. Bands are [start, end) in grid units. The
// 30 x 40 unit frame is centered with a 2-unit stroke, and its corners sit 25 units from the
// center.
const LEDGER_OUTER_X = [17, 47];
const LEDGER_OUTER_Y = [12, 52];
const LEDGER_INNER_X = [19, 45];
const LEDGER_INNER_Y = [14, 50];
// Left edge of the vertical rule before the amount column: 16 units of description to its left.
const LEDGER_AMOUNT_RULE_LEFT = 35;

/**
 * Ledger painter for one icon size. Hairline rules are about 1% of the icon (2 px at 192, 5 px
 * at 512) and are laid out in whole pixels: three single rules and a double rule (two hairlines
 * one grid unit apart, above the total row) divide the page into five equal rows of 19 px at
 * 192 and 51 px at 512, so every rule edge is a pixel boundary.
 */
function createLedgerPainter(size) {
  const unitPx = size / GRID;
  const hairlinePx = Math.round(size / 96);
  const innerTopPx = LEDGER_INNER_Y[0] * unitPx;
  const innerHeightPx = (LEDGER_INNER_Y[1] - LEDGER_INNER_Y[0]) * unitPx;
  const rowPx = (innerHeightPx - 5 * hairlinePx - unitPx) / 5;
  if (!Number.isInteger(rowPx)) {
    throw new Error(`Ledger rows are not whole pixels at ${size} px.`);
  }
  // Tops of the three single rules and the first line of the double rule, then its second line.
  const ruleTopsPx = [1, 2, 3, 4].map((row) => innerTopPx + row * rowPx + (row - 1) * hairlinePx);
  ruleTopsPx.push(ruleTopsPx[3] + hairlinePx + unitPx);
  const hairlineBand = (startPx) => [startPx / unitPx, (startPx + hairlinePx) / unitPx];
  const rowRules = ruleTopsPx.map(hairlineBand);
  const amountRule = hairlineBand(LEDGER_AMOUNT_RULE_LEFT * unitPx);

  /** Palette index for a sample at (x, y) grid units: 0 paper, 1 ink-carbon. */
  return function paintLedgerFrame(x, y) {
    if (!within(x, LEDGER_OUTER_X) || !within(y, LEDGER_OUTER_Y)) return 0;
    if (!within(x, LEDGER_INNER_X) || !within(y, LEDGER_INNER_Y)) return 1;
    if (within(x, amountRule)) return 1;
    for (const band of rowRules) {
      if (within(y, band)) return 1;
    }
    return 0;
  };
}

// Ronda: an amber lantern ring inside an aluminum ring on slate-iron, sharing the center.
// Radius bands are [inner, outer) in grid units; 3 units of slate-iron separate the rings, and
// the outer edge (22 units) stays inside the safe zone.
const ALUMINUM_RING = [20, 22];
const LANTERN_RING = [13, 17];

/** Palette index for a sample at (x, y) grid units: 0 slate-iron, 1 aluminum, 2 amber. */
function paintLanternRings(x, y) {
  const radius = Math.sqrt((x - CENTER) ** 2 + (y - CENTER) ** 2);
  if (within(radius, ALUMINUM_RING)) return 1;
  if (within(radius, LANTERN_RING)) return 2;
  return 0;
}

// Palette index 0 is the full-bleed surface. createPainter(size) returns paint(x, y), which
// gives the palette index for one sample.
const ICONS = [
  {
    dir: 'apps/peti-kas/public/icons',
    palette: [SURFACE_PAPER, INK_CARBON],
    createPainter: createLedgerPainter,
  },
  {
    dir: 'apps/ronda/public/icons',
    palette: [SURFACE_SLATE_IRON, INK_ALUMINUM, INK_RESURRECTING_DARK],
    createPainter: () => paintLanternRings,
  },
];

/** sRGB byte to linear light (the sRGB transfer function used by WCAG 2.x). */
function srgbToLinear(byte) {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Linear light to an sRGB byte. */
function linearToSrgb(value) {
  const c = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
  return Math.min(255, Math.max(0, Math.round(c * 255)));
}

/**
 * Paints a size x size RGB image. A pixel whose samples all hit one palette color gets that
 * color's exact bytes; edge pixels blend their samples in linear light.
 * @returns {Buffer} rows of RGB bytes, top to bottom
 */
function renderPixels(size, palette, paint) {
  const linearPalette = palette.map((color) => color.map(srgbToLinear));
  const sampleCount = SAMPLES_PER_AXIS * SAMPLES_PER_AXIS;
  const unitsPerPixel = GRID / size;
  const counts = new Uint32Array(palette.length);
  const pixels = Buffer.alloc(size * size * 3);

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      counts.fill(0);
      for (let sy = 0; sy < SAMPLES_PER_AXIS; sy += 1) {
        const y = (py + (sy + 0.5) / SAMPLES_PER_AXIS) * unitsPerPixel;
        for (let sx = 0; sx < SAMPLES_PER_AXIS; sx += 1) {
          const x = (px + (sx + 0.5) / SAMPLES_PER_AXIS) * unitsPerPixel;
          counts[paint(x, y)] += 1;
        }
      }

      const offset = (py * size + px) * 3;
      const solid = counts.indexOf(sampleCount);
      for (let channel = 0; channel < 3; channel += 1) {
        if (solid !== -1) {
          pixels[offset + channel] = palette[solid][channel];
          continue;
        }
        let sum = 0;
        for (let index = 0; index < palette.length; index += 1) {
          sum += counts[index] * linearPalette[index][channel];
        }
        pixels[offset + channel] = linearToSrgb(sum / sampleCount);
      }
    }
  }
  return pixels;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Length, type, data, and a CRC-32 over type and data. */
function pngChunk(type, data) {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const chunk = Buffer.alloc(typeAndData.length + 8);
  chunk.writeUInt32BE(data.length, 0);
  typeAndData.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(typeAndData), typeAndData.length + 4);
  return chunk;
}

/** Encodes RGB rows as an 8-bit truecolor PNG with one IDAT chunk. */
function encodePng(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); // width
  header.writeUInt32BE(size, 4); // height
  header[8] = 8; // bit depth
  header[9] = 2; // color type 2: RGB
  // Bytes 10 to 12 stay 0: deflate compression, standard filter method, no interlace.

  const rowBytes = size * 3;
  // Every scanline starts with filter type 0 (None), which Buffer.alloc already wrote.
  const scanlines = Buffer.alloc((rowBytes + 1) * size);
  for (let row = 0; row < size; row += 1) {
    pixels.copy(scanlines, row * (rowBytes + 1) + 1, row * rowBytes, (row + 1) * rowBytes);
  }

  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(scanlines, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const icon of ICONS) {
  const dirUrl = new URL(`../${icon.dir}/`, import.meta.url);
  mkdirSync(dirUrl, { recursive: true });
  for (const size of SIZES) {
    const png = encodePng(size, renderPixels(size, icon.palette, icon.createPainter(size)));
    writeFileSync(new URL(`icon-${size}.png`, dirUrl), png);
    console.log(`${icon.dir}/icon-${size}.png  ${size}x${size}  ${png.length} bytes`);
  }
}
