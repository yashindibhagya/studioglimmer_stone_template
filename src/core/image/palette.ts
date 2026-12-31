/**
 * Finds the main colours of an image, so the user can see what the artwork needs before
 * choosing stones. Pure pixel maths: no DOM, runs in tests.
 */
import { hexToRgb, matchDistanceSq, rgbToHex, rgbToOklab } from "../color";
import type { Raster } from "../types";

export interface ImageColor {
  hex: string;
  /** Fraction of the opaque image area, 0 to 1. */
  share: number;
}

export interface PaletteOptions {
  /** Most colours to return. */
  maxColors?: number;
  /** Colours closer than this in OKLab are treated as one. */
  mergeDistance?: number;
  /** Colours covering less than this fraction are ignored (specks). */
  minShare?: number;
}

/** A colour is a real part of the design only if at least this share of its pixels sit inside an area of it. */
const MIN_INTERIOR = 0.3;

const oklabDistance = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The dominant colours of an image, largest area first. Transparent pixels are ignored. */
export function extractPalette(src: Raster, options: PaletteOptions = {}): ImageColor[] {
  const { maxColors = 10, mergeDistance = 0.075, minShare = 0.01 } = options;
  // 1. Histogram on a 5-bit-per-channel grid, keeping true colour sums so averages stay exact.
  const count = new Uint32Array(32768), sumR = new Uint32Array(32768), sumG = new Uint32Array(32768), sumB = new Uint32Array(32768);
  const stride = Math.max(1, Math.floor(Math.sqrt((src.width * src.height) / 60000)));
  let total = 0;
  for (let y = 0; y < src.height; y += stride) {
    for (let x = 0; x < src.width; x += stride) {
      const i = (y * src.width + x) * 4;
      if (src.data[i + 3] < 128) continue;
      const r = src.data[i], g = src.data[i + 1], b = src.data[i + 2];
      const bin = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      count[bin]++; sumR[bin] += r; sumG[bin] += g; sumB[bin] += b;
      total++;
    }
  }
  if (total === 0) return [];

  // 2. Merge similar bins, biggest first, so each cluster is anchored on a solid area of colour
  //    and the blended pixels along edges fall into their nearest neighbour.
  const bins: number[] = [];
  for (let bin = 0; bin < 32768; bin++) if (count[bin]) bins.push(bin);
  bins.sort((a, b) => count[b] - count[a]);
  const clusters: Array<{ lab: [number, number, number]; n: number; r: number; g: number; b: number }> = [];
  const owner: number[] = [];
  for (const bin of bins) {
    const n = count[bin];
    const lab = rgbToOklab(sumR[bin] / n, sumG[bin] / n, sumB[bin] / n);
    let best = -1, bestD = mergeDistance;
    for (let c = 0; c < clusters.length; c++) {
      const d = oklabDistance(lab, clusters[c].lab);
      if (d < bestD) { bestD = d; best = c; }
    }
    if (best >= 0) {
      const c = clusters[best];
      c.n += n; c.r += sumR[bin]; c.g += sumG[bin]; c.b += sumB[bin];
      owner.push(best);
    } else {
      owner.push(clusters.length);
      clusters.push({ lab, n, r: sumR[bin], g: sumG[bin], b: sumB[bin] });
    }
  }

  // 3. Where two colours meet, the pixels on the border are blends of both (grey between black
  //    and white). Those are not colours of the design. They only ever occur as thin fringes, so
  //    a colour is kept only if enough of its pixels are surrounded by the same colour.
  const clusterOf = new Int16Array(32768).fill(-1);
  for (let k = 0; k < bins.length; k++) clusterOf[bins[k]] = owner[k];
  const interior = new Uint32Array(clusters.length), seen = new Uint32Array(clusters.length);
  const at = (x: number, y: number) => {
    const i = (y * src.width + x) * 4;
    return src.data[i + 3] < 128 ? -2 : clusterOf[((src.data[i] >> 3) << 10) | ((src.data[i + 1] >> 3) << 5) | (src.data[i + 2] >> 3)];
  };
  for (let y = 1; y < src.height - 1; y += stride) {
    for (let x = 1; x < src.width - 1; x += stride) {
      const c = at(x, y);
      if (c < 0) continue;
      seen[c]++;
      if (at(x - 1, y) === c && at(x + 1, y) === c && at(x, y - 1) === c && at(x, y + 1) === c) interior[c]++;
    }
  }
  return clusters
    .filter((c, k) => c.n / total >= minShare && (seen[k] === 0 || interior[k] / seen[k] >= MIN_INTERIOR))
    .sort((a, b) => b.n - a.n)
    .slice(0, maxColors)
    .map((c) => ({ hex: rgbToHex({ r: Math.round(c.r / c.n), g: Math.round(c.g / c.n), b: Math.round(c.b / c.n) }), share: c.n / total }));
}

/**
 * How well one colour stands in for another, using the same measure the placement engine
 * matches with (hue counts more than lightness). About 0.03 is barely visible.
 */
export function colorDistance(hexA: string, hexB: string): number {
  const a = hexToRgb(hexA), b = hexToRgb(hexB);
  return Math.sqrt(matchDistanceSq(rgbToOklab(a.r, a.g, a.b), rgbToOklab(b.r, b.g, b.b)));
}

/** A plain name for a colour, for example "Yellow" or "Dark grey". */
export function describeColor(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  const [L, A, B] = rgbToOklab(r, g, b);
  const chroma = Math.hypot(A, B);
  if (chroma < 0.035) return L > 0.93 ? "White" : L < 0.25 ? "Black" : L > 0.75 ? "Light grey" : L < 0.5 ? "Dark grey" : "Grey";
  const hue = ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  let name: string;
  if (hue < 15 || hue >= 345) name = L > 0.72 ? "Pink" : "Red";
  else if (hue < 45) name = L < 0.5 ? "Brown" : L > 0.78 ? "Pink" : "Red";
  else if (hue < 75) name = L < 0.55 ? "Brown" : "Orange";
  else if (hue < 112) name = L < 0.55 ? "Brown" : "Yellow";
  else if (hue < 165) name = "Green";
  else if (hue < 215) name = "Teal";
  else if (hue < 285) name = "Blue";
  else if (hue < 325) name = "Purple";
  else name = "Pink";
  if (name === "Brown" || name === "Pink") return name;
  return L > 0.86 ? `Light ${name.toLowerCase()}` : L < 0.42 ? `Dark ${name.toLowerCase()}` : name;
}
