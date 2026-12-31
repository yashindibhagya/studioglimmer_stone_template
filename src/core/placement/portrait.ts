/**
 * Portrait placement: shading made from stone density.
 *
 * Instead of filling colour regions, every stone is a point of light. Bright parts of the
 * picture get stones packed as tightly as the clearance allows, darker parts get them
 * further apart, and the darkest are left bare, so a photograph keeps its shading with a
 * single stone colour on a contrasting backing.
 *
 * The method is variable-density dart throwing: every position on a fine grid is tried once,
 * brightest tones first, and a stone is kept only if it is far enough from all stones placed
 * so far. "Far enough" grows as the picture gets darker. Physical clearance is always
 * enforced, so the result can be glued exactly as generated.
 */
import { PaletteMapper } from "../color";
import { boxBlur } from "../image/ops";
import type { PlacementSettings, Raster, Rect, Stone, StoneColorDef, StoneSizeDef } from "../types";
import { roundMm, type PixelMapper } from "../units";
import type { ClearanceTable } from "./clearance";

export interface PortraitInput {
  raster: Raster;
  mapper: PixelMapper;
  /** Where stone centres may be considered: the image, clipped to the printable area. */
  domain: Rect;
  /** Whole stones must stay inside this. */
  area: Rect;
  /** Sizes to use, any order. */
  sizes: StoneSizeDef[];
  palette: readonly StoneColorDef[];
  clearance: ClearanceTable;
  settings: PlacementSettings;
  maxStones: number;
  onProgress: (stage: string, fraction: number) => void;
}

export class PortraitLimitError extends Error {}

/** Small deterministic generator, so the same settings always give the same design. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Brightness of every pixel as the stones should reproduce it: 0 = no stones, 1 = packed.
 * Levels are stretched so the picture's own darkest and brightest tones span the full range.
 */
/** Box blur of a single-channel map, run twice for a smoother falloff. */
function blurMap(map: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.max(1, Math.round(radius));
  let from = map;
  for (let round = 0; round < 2; round++) {
    const mid = new Float32Array(w * h), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += from[y * w + Math.min(w - 1, Math.max(0, k))];
      for (let x = 0; x < w; x++) {
        mid[y * w + x] = sum / (2 * r + 1);
        sum += from[y * w + Math.min(w - 1, x + r + 1)] - from[y * w + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += mid[Math.min(h - 1, Math.max(0, k)) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = sum / (2 * r + 1);
        sum += mid[Math.min(h - 1, y + r + 1) * w + x] - mid[Math.max(0, y - r) * w + x];
      }
    }
    from = out;
  }
  return from;
}

export function toneMap(
  raster: Raster, blurPx: number, settings: Pick<PlacementSettings, "portraitInvert" | "portraitBalance" | "detailSensitivity">, detailPx = 0,
): Float32Array {
  const src = boxBlur(raster, blurPx).data;
  const n = raster.width * raster.height;
  const tone = new Float32Array(n);
  const histogram = new Uint32Array(256);
  let opaque = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = src[p + 3] / 255;
    if (a < 0.5) { tone[i] = -1; continue; }
    let l = (0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2]) / 255;
    if (settings.portraitInvert) l = 1 - l;
    tone[i] = l;
    histogram[Math.min(255, Math.round(l * 255))]++;
    opaque++;
  }
  // Percentiles rather than the extremes, so a few stray pixels do not decide the range.
  const percentile = (f: number) => {
    let seen = 0;
    for (let v = 0; v < 256; v++) { seen += histogram[v]; if (seen >= opaque * f) return v / 255; }
    return 1;
  };
  let lo = opaque ? percentile(0.01) : 0, hi = opaque ? percentile(0.995) : 1;
  if (hi - lo < 0.08) { lo = 0; hi = Math.max(hi, 0.08); }
  // Balance 0.5 is neutral; higher lifts the midtones (more stones), lower darkens them.
  const gamma = Math.pow(2, (0.5 - settings.portraitBalance) * 3);
  for (let i = 0; i < n; i++) {
    if (tone[i] < 0) { tone[i] = 0; continue; }
    const t = Math.min(1, Math.max(0, (tone[i] - lo) / (hi - lo)));
    tone[i] = Math.pow(t, gamma);
  }
  // Local contrast: features such as eyes, lips and strands of hair are small differences in
  // tone. Exaggerating each point's difference from its surroundings keeps them readable
  // once the picture is reduced to stones.
  const boost = settings.detailSensitivity * 1.5;
  if (boost > 0 && detailPx >= 1) {
    const around = blurMap(tone, raster.width, raster.height, detailPx);
    for (let i = 0; i < n; i++) if (tone[i] > 0) tone[i] = Math.min(1, Math.max(0, tone[i] + boost * (tone[i] - around[i])));
  }
  return tone;
}

export function placePortrait(input: PortraitInput): Stone[] {
  const { raster, mapper, domain, area, clearance, settings, palette } = input;
  const { width: w, height: h } = raster;
  const asc = [...input.sizes].sort((a, b) => a.diameterMm - b.diameterMm);
  const smallest = asc[0];
  const pitchOf = (s: StoneSizeDef) => s.diameterMm + clearance.gap(s.id, s.id);
  const PAD = 0.003; // positions are rounded to a micrometre; this keeps rounding from eating the clearance

  input.onProgress("Reading light and shadow", 0.08);
  const tone = toneMap(raster, (smallest.diameterMm / 2) * mapper.pxPerMm * 0.7, settings, smallest.diameterMm * 3 * mapper.pxPerMm);
  const toneAt = (x: number, y: number): number => {
    const px = Math.floor(mapper.mmToPxX(x)), py = Math.floor(mapper.mmToPxY(y));
    return px < 0 || py < 0 || px >= w || py >= h ? 0 : tone[py * w + px];
  };

  // Colour: with one stone colour everything uses it; with several, each stone takes the
  // colour nearest to the picture at that point. Colours marked "leave empty" get no stone.
  const skip = new Set(settings.skipColorIds);
  const usable = palette.filter((c) => !skip.has(c.id));
  if (usable.length === 0) return [];
  const colourMapper = palette.length > 1 ? new PaletteMapper(palette) : null;
  const colourAt = (x: number, y: number): string | null => {
    if (!colourMapper) return usable[0].id;
    const px = Math.min(w - 1, Math.max(0, Math.floor(mapper.mmToPxX(x)))), py = Math.min(h - 1, Math.max(0, Math.floor(mapper.mmToPxY(y))));
    const p = (py * w + px) * 4;
    const c = palette[colourMapper.nearest(raster.data[p], raster.data[p + 1], raster.data[p + 2])];
    return skip.has(c.id) ? null : c.id;
  };

  const cutoff = Math.max(0.02, settings.portraitShadows);
  // Centre-to-centre spacing a stone of this size wants at this tone. Coverage is proportional
  // to tone: a quarter of the brightness means stones twice as far apart.
  const spacing = (s: StoneSizeDef, t: number) => pitchOf(s) / Math.sqrt(settings.density * t);
  const maxSpacing = spacing(asc[asc.length - 1], cutoff);

  // Larger sizes are reserved for broad, evenly bright areas, where they add sparkle without
  // costing detail. Everything else is drawn with the smallest size.
  const needs = new Map<string, number>();
  asc.forEach((s, k) => needs.set(s.id, k === 0 ? 0 : asc.length === 2 ? 0.7 : 0.6 + (0.3 * (k - 1)) / (asc.length - 2)));

  // Placed stones, in flat arrays plus a grid of cells for neighbour lookups.
  const xs: number[] = [], ys: number[] = [], want: number[] = [], sizeIdx: number[] = [], colours: string[] = [];
  const cell = Math.max(pitchOf(smallest) * 2, maxSpacing / 6);
  const cols = Math.ceil(area.w / cell) + 2, rows = Math.ceil(area.h / cell) + 2;
  const grid: Array<number[] | undefined> = new Array(cols * rows);
  const cellOf = (v: number, origin: number) => Math.floor((v - origin) / cell) + 1;
  const gaps = asc.map((a) => asc.map((b) => a.diameterMm / 2 + b.diameterMm / 2 + clearance.gap(a.id, b.id) + PAD));

  const free = (x: number, y: number, k: number, own: number): boolean => {
    // No stone needs more room than the geometric mean of the two spacings involved.
    const reach = Math.max(Math.sqrt(own * maxSpacing), gaps[k][asc.length - 1]);
    const cx0 = Math.max(0, cellOf(x - reach, area.x)), cx1 = Math.min(cols - 1, cellOf(x + reach, area.x));
    const cy0 = Math.max(0, cellOf(y - reach, area.y)), cy1 = Math.min(rows - 1, cellOf(y + reach, area.y));
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const list = grid[cy * cols + cx];
        if (!list) continue;
        for (let n = 0; n < list.length; n++) {
          const j = list[n];
          const dx = xs[j] - x, dy = ys[j] - y;
          const min = Math.max(gaps[k][sizeIdx[j]], Math.sqrt(own * want[j]));
          if (dx * dx + dy * dy < min * min) return false;
        }
      }
    }
    return true;
  };

  /** Places a stone here if the tone, the size rules and the spacing all allow it. Returns its index, or -1. */
  const tryStone = (x: number, y: number, k: number, minTone: number): number => {
    const size = asc[k];
    const t = toneAt(x, y);
    if (t < cutoff || t < minTone) return -1;
    if (k > 0) {
      // A larger stone must sit on evenly bright ground: check its rim as well as its centre.
      const e = (size.diameterMm / 2) * 0.8;
      const lowest = Math.min(toneAt(x - e, y), toneAt(x + e, y), toneAt(x, y - e), toneAt(x, y + e));
      if (lowest < minTone || t - lowest > 0.15) return -1;
    }
    const own = spacing(size, t);
    if (!free(x, y, k, own)) return -1;
    const colour = colourAt(x, y);
    if (!colour) return -1;
    if (xs.length >= input.maxStones) throw new PortraitLimitError();
    const id = xs.length;
    xs.push(x); ys.push(y); want.push(own); sizeIdx.push(k); colours.push(colour);
    (grid[cellOf(y, area.y) * cols + cellOf(x, area.x)] ??= []).push(id);
    return id;
  };
  // The six directions of a honeycomb first, then the angles in between.
  const DIRECTIONS: Array<[number, number]> = [0, 60, 120, 180, 240, 300, 30, 90, 150, 210, 270, 330, 15, 45, 75, 105, 135, 165, 195, 225, 255, 285, 315, 345]
    .map((deg) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]);

  const random = mulberry32(0x9e3779b1 ^ (w * 73856093) ^ (h * 19349663));
  const BANDS = 12;
  const step = pitchOf(smallest) / 3;

  for (let k = asc.length - 1; k >= 0; k--) {
    const size = asc[k], r = size.diameterMm / 2;
    const needed = needs.get(size.id) ?? 0;
    const x0 = Math.max(domain.x, area.x + r), x1 = Math.min(domain.x + domain.w, area.x + area.w - r);
    const y0 = Math.max(domain.y, area.y + r), y1 = Math.min(domain.y + domain.h, area.y + area.h - r);
    if (x1 < x0 || y1 < y0) continue;
    const nx = Math.floor((x1 - x0) / step) + 1, ny = Math.floor((y1 - y0) / step) + 1;

    // Sort the candidate positions into tone bands, brightest first, so that tightly packed
    // highlights are settled before the sparse shadows around them and keep a crisp edge.
    const bands: number[][] = Array.from({ length: BANDS }, () => []);
    for (let iy = 0; iy < ny; iy++) {
      for (let ix = 0; ix < nx; ix++) {
        const t = toneAt(x0 + ix * step, y0 + iy * step);
        if (t < cutoff || t < needed) continue;
        bands[Math.min(BANDS - 1, Math.floor((1 - t) * BANDS))].push(iy * nx + ix);
      }
    }
    // Stones whose growth stopped at the edge of a tone band, to be continued in the next band.
    let frontier: number[] = [];
    const grow = (queue: number[], floor: number, waiting: number[]): void => {
      for (let q = 0; q < queue.length; q++) {
        const p = queue[q];
        let held = false;
        // Each stone starts its ring of neighbours at its own angle, so no lattice forms
        // whose seams would show up as lines that are not in the picture.
        const turn = random() * Math.PI * 2, cos = Math.cos(turn), sin = Math.sin(turn);
        for (const [bx, by] of DIRECTIONS) {
          const ux = bx * cos - by * sin, uy = bx * sin + by * cos;
          // The distance depends on the tone at the far end, so home in on it.
          let d = want[p], t = 0;
          for (let pass = 0; pass < 3; pass++) {
            t = toneAt(xs[p] + ux * d, ys[p] + uy * d);
            if (t < cutoff) { d = -1; break; }
            d = Math.max(gaps[k][sizeIdx[p]], Math.sqrt(spacing(size, t) * want[p])) * 1.0005 + PAD;
          }
          if (d < 0) continue;
          if (t < floor) { held = true; continue; }
          const gx = roundMm(xs[p] + ux * d), gy = roundMm(ys[p] + uy * d);
          if (gx < x0 || gx > x1 || gy < y0 || gy > y1) continue;
          const grown = tryStone(gx, gy, k, needed);
          if (grown >= 0) queue.push(grown);
        }
        if (held) waiting.push(p);
      }
    };
    for (let b = 0; b < BANDS; b++) {
      const list = bands[b];
      input.onProgress(`Placing ${size.name}`, 0.15 + 0.8 * ((asc.length - 1 - k + b / BANDS) / asc.length));
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const swap = list[i]; list[i] = list[j]; list[j] = swap;
      }
      const floor = 1 - (b + 1) / BANDS;
      const waiting: number[] = [];
      // Continue outwards from the previous band first, so the bands join without a seam.
      grow(frontier, floor, waiting);
      for (const c of list) {
        // A little jitter hides the candidate grid without changing the spacing rules.
        const x = roundMm(Math.min(x1, Math.max(x0, x0 + (c % nx) * step + (random() - 0.5) * step)));
        const y = roundMm(Math.min(y1, Math.max(y0, y0 + Math.floor(c / nx) * step + (random() - 0.5) * step)));
        const seed = tryStone(x, y, k, needed);
        // Grow outwards from the new stone: each neighbour is set exactly as close as the
        // spacing allows, which packs stones far tighter and more evenly than chance would.
        if (seed >= 0) grow([seed], floor, waiting);
      }
      frontier = waiting;
    }
  }

  return xs.map((x, i) => ({ id: 0, x, y: ys[i], d: asc[sizeIdx[i]].diameterMm, sizeId: asc[sizeIdx[i]].id, colorId: colours[i], rotation: 0, active: true }));
}
