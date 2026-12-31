/**
 * Turns the prepared image into the maps the placement engine reads:
 * which stone colour each pixel is, where the artwork is, where its edges are,
 * and how much open space surrounds every point (in millimetres).
 */
import { PaletteMapper, reducePalette } from "../color";
import { boxBlur, luminanceMap, sobelMagnitude } from "../image/ops";
import type { Raster, StoneColorDef } from "../types";
import type { PixelMapper } from "../units";

export const EMPTY = 255;

export interface Analysis {
  width: number;
  height: number;
  mapper: PixelMapper;
  /** Palette colours actually used by this design. */
  palette: StoneColorDef[];
  /** Index into `palette` per pixel, or EMPTY where the image is transparent. */
  labels: Uint8Array;
  /** 1 where a stone may sit: opaque and not a skipped colour. */
  solid: Uint8Array;
  /** 1 on colour-region borders, artwork borders and detected image edges. */
  edges: Uint8Array;
  /** Distance from each pixel to the nearest edge, in millimetres. */
  spaceMm: Float32Array;
}

export interface AnalysisOptions {
  maxColors: number;
  skipColorIds: readonly string[];
  detailSensitivity: number;
  /** Smallest stone diameter in use; detail finer than this cannot be reproduced. */
  smallestDiameterMm: number;
}

export function analyseImage(raster: Raster, mapper: PixelMapper, palette: readonly StoneColorDef[], opts: AnalysisOptions): Analysis {
  const { width: w, height: h } = raster;
  const n = w * h;
  const pxPerMm = mapper.pxPerMm;

  // A light blur removes pixel noise without wiping out fine lines, which the engine follows.
  const blurRadius = Math.round(opts.smallestDiameterMm * pxPerMm * 0.09);
  const blurred = boxBlur(raster, blurRadius);
  const src = blurred.data;

  // Colour segmentation: histogram, choose the palette subset, then label every pixel.
  const histogram = new Uint32Array(32768);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (src[p + 3] >= 128) histogram[((src[p] >> 3) << 10) | ((src[p + 1] >> 3) << 5) | (src[p + 2] >> 3)]++;
  }
  const skipIds = new Set(opts.skipColorIds);
  const skipCount = palette.filter((c) => skipIds.has(c.id)).length;
  const keptIdx = reducePalette(histogram, palette, Math.max(1, opts.maxColors) + skipCount);
  const kept = keptIdx.map((i) => palette[i]);
  const paletteMapper = new PaletteMapper(kept);
  const skip = kept.map((c) => skipIds.has(c.id));

  const labels = new Uint8Array(n).fill(EMPTY);
  const solid = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (src[p + 3] < 128) continue;
    const l = paletteMapper.nearest(src[p], src[p + 1], src[p + 2]);
    labels[i] = l;
  }
  removeBlendHalos(labels, src, w, h, paletteMapper, blurRadius + 2);
  for (let i = 0; i < n; i++) if (labels[i] !== EMPTY && !skip[labels[i]]) solid[i] = 1;

  // Edges: borders between colour regions (which include the artwork outline)…
  const edges = new Uint8Array(n);
  // A border is marked on whichever of the two pixels is placeable, so outlines stay on the design.
  const mark = (i: number, j: number) => {
    if (labels[i] !== labels[j]) edges[solid[i] || !solid[j] ? i : j] = 1;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x + 1 < w) mark(i, i + 1);
      if (y + 1 < h) mark(i, i + w);
    }
  }
  // …plus tonal edges inside regions, when the user asks for more detail.
  if (opts.detailSensitivity > 0) cannyInto(edges, blurred, opts.detailSensitivity);

  return { width: w, height: h, mapper, palette: kept, labels, solid, edges, spaceMm: distanceToEdges(edges, w, h, pxPerMm) };
}

/** A pixel this far from its stone colour is a poor match, typically a blend of two colours. */
const WEAK_MATCH = 0.2;

/**
 * Where two colours meet, the pixels along the border are a blend of both. That blend can be
 * closest to a third stone colour (black fading into white passes through grey, which sits
 * nearer to gold or silver than to either), which draws a false outline in that third colour
 * around every shape. Each poorly matched pixel is given the colour of a well matched
 * neighbour instead, so borders stay between the two colours that actually meet.
 */
function removeBlendHalos(labels: Uint8Array, src: Uint8ClampedArray, w: number, h: number, mapper: PaletteMapper, reach: number): void {
  const n = w * h;
  const weak = new Uint8Array(n);
  let any = false;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    if (labels[i] !== EMPTY && mapper.mismatch(src[p], src[p + 1], src[p + 2]) > WEAK_MATCH) { weak[i] = 1; any = true; }
  }
  if (!any) return;
  const original = labels.slice();
  const present = new Uint8Array(256);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!weak[i]) continue;
      // Which stone colours have solid, well matched pixels close by?
      present.fill(0);
      let kinds = 0;
      for (let yy = Math.max(0, y - reach); yy <= Math.min(h - 1, y + reach); yy++) {
        for (let xx = Math.max(0, x - reach); xx <= Math.min(w - 1, x + reach); xx++) {
          const j = yy * w + xx;
          if (weak[j] || original[j] === EMPTY || present[original[j]]) continue;
          present[original[j]] = 1;
          kinds++;
        }
      }
      // Nothing solid nearby: this is a real area of an in-between colour, so leave it alone.
      if (kinds === 0) continue;
      let best = original[i], bestD = Infinity;
      for (let l = 0; l < mapper.palette.length; l++) {
        if (!present[l]) continue;
        const d = mapper.distanceTo(src[i * 4], src[i * 4 + 1], src[i * 4 + 2], l);
        if (d < bestD) { bestD = d; best = l; }
      }
      labels[i] = best;
    }
  }
}

/** Simplified Canny: Sobel, non-maximum suppression, then hysteresis. */
function cannyInto(edges: Uint8Array, raster: Raster, sensitivity: number): void {
  const { width: w, height: h } = raster;
  const dir = new Float32Array(w * h);
  const mag = sobelMagnitude(luminanceMap(raster), w, h, dir);
  const high = 420 - 340 * Math.max(0, Math.min(1, sensitivity));
  const low = high * 0.4;
  const thin = new Uint8Array(w * h); // 1 = weak, 2 = strong
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const m = mag[i];
      if (m < low) continue;
      // Compare against the two neighbours along the gradient direction.
      const a = ((dir[i] * 4) / Math.PI + 8.5) | 0;
      const sector = a % 4;
      const off = sector === 0 ? 1 : sector === 1 ? w + 1 : sector === 2 ? w : w - 1;
      if (m >= mag[i - off] && m > mag[i + off]) thin[i] = m >= high ? 2 : 1;
    }
  }
  const stack: number[] = [];
  for (let i = 0; i < thin.length; i++) if (thin[i] === 2) stack.push(i);
  while (stack.length) {
    const i = stack.pop()!;
    if (edges[i] === 2) continue;
    edges[i] = 2;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const j = i + dy * w + dx;
        if (j >= 0 && j < thin.length && thin[j] && edges[j] !== 2) stack.push(j);
      }
    }
  }
  for (let i = 0; i < edges.length; i++) if (edges[i]) edges[i] = 1;
}

/**
 * Exact Euclidean distance, in pixels, from every pixel to the nearest pixel where `mask` is set
 * (0 on the mask itself). Linear time: one pass of lower-envelope-of-parabolas per column, then per row.
 */
export function distanceToMask(mask: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e12;
  const out = new Float32Array(w * h);
  const size = Math.max(w, h);
  const f = new Float64Array(size), d = new Float64Array(size), z = new Float64Array(size + 1);
  const v = new Int32Array(size);
  const pass = (n: number) => {
    let k = 0;
    v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s2: number;
      for (;;) {
        const p0 = v[k];
        s2 = (f[q] + q * q - (f[p0] + p0 * p0)) / (2 * q - 2 * p0);
        if (s2 > z[k] || k === 0) break;
        k--;
      }
      if (s2 <= z[k]) { v[0] = q; z[0] = -INF; z[1] = INF; k = 0; continue; }
      k++;
      v[k] = q; z[k] = s2; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      const p0 = v[k];
      d[q] = (q - p0) * (q - p0) + f[p0];
    }
  };
  const sq = new Float64Array(w * h);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = mask[y * w + x] ? 0 : INF;
    pass(h);
    for (let y = 0; y < h; y++) sq[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = sq[y * w + x];
    pass(w);
    for (let x = 0; x < w; x++) out[y * w + x] = Math.sqrt(Math.min(d[x], 1e10));
  }
  return out;
}

/** Two-pass 3-4 chamfer distance transform, returned in millimetres. */
export function distanceToEdges(edges: Uint8Array, w: number, h: number, pxPerMm: number): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = edges[i] ? 0 : INF;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i];
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, d[i - 1] + 3);
      if (y > 0) {
        v = Math.min(v, d[i - w] + 3);
        if (x > 0) v = Math.min(v, d[i - w - 1] + 4);
        if (x < w - 1) v = Math.min(v, d[i - w + 1] + 4);
      }
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i];
      if (v === 0) continue;
      if (x < w - 1) v = Math.min(v, d[i + 1] + 3);
      if (y < h - 1) {
        v = Math.min(v, d[i + w] + 3);
        if (x < w - 1) v = Math.min(v, d[i + w + 1] + 4);
        if (x > 0) v = Math.min(v, d[i + w - 1] + 4);
      }
      d[i] = v;
    }
  }
  const scale = 1 / (3 * pxPerMm);
  for (let i = 0; i < d.length; i++) d[i] = d[i] >= INF ? 1e6 : d[i] * scale;
  return d;
}

export interface DiscSample {
  /** Fraction of the footprint on placeable artwork. */
  coverage: number;
  /** Most common palette index under the footprint, or EMPTY. */
  label: number;
  /** Share of the footprint taken by that colour. */
  purity: number;
}

// Unit-disc sample points: the centre plus two rings.
const DISC: Array<[number, number]> = [[0, 0]];
for (let k = 0; k < 6; k++) DISC.push([0.5 * Math.cos((k * Math.PI) / 3), 0.5 * Math.sin((k * Math.PI) / 3)]);
for (let k = 0; k < 10; k++) DISC.push([0.88 * Math.cos((k * Math.PI) / 5 + 0.3), 0.88 * Math.sin((k * Math.PI) / 5 + 0.3)]);

/**
 * Samples the image under a stone's physical footprint.
 * `placeableOnly` ignores skipped colours when choosing the stone colour (used for outlines).
 */
export function sampleDisc(a: Analysis, xMm: number, yMm: number, radiusMm: number, counts: Uint16Array, placeableOnly = false): DiscSample {
  const cx = a.mapper.mmToPxX(xMm);
  const cy = a.mapper.mmToPxY(yMm);
  const rx = radiusMm * a.mapper.pxPerMmX;
  const ry = radiusMm * a.mapper.pxPerMmY;
  counts.fill(0);
  let solid = 0;
  let counted = 0;
  for (let k = 0; k < DISC.length; k++) {
    const x = Math.floor(cx + DISC[k][0] * rx);
    const y = Math.floor(cy + DISC[k][1] * ry);
    if (x < 0 || y < 0 || x >= a.width || y >= a.height) continue;
    const i = y * a.width + x;
    if (a.solid[i]) solid++;
    else if (placeableOnly) continue;
    const l = a.labels[i];
    if (l === EMPTY) continue;
    counts[l]++;
    counted++;
  }
  let label = EMPTY;
  let best = 0;
  for (let l = 0; l < a.palette.length; l++) {
    if (counts[l] > best) {
      best = counts[l];
      label = l;
    }
  }
  return { coverage: solid / DISC.length, label, purity: counted ? best / DISC.length : 0 };
}

export function spaceAt(a: Analysis, xMm: number, yMm: number): number {
  const x = Math.floor(a.mapper.mmToPxX(xMm));
  const y = Math.floor(a.mapper.mmToPxY(yMm));
  if (x < 0 || y < 0 || x >= a.width || y >= a.height) return 0;
  return a.spaceMm[y * a.width + x];
}
