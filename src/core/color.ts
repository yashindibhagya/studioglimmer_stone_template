import type { StoneColorDef } from "./types";

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function normalizeHex(input: string): string | null {
  let s = input.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(s)) s = s.split("").map((c) => c + c).join("");
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
  return `#${s.toLowerCase()}`;
}

export function hexToRgb(hex: string): Rgb {
  const n = normalizeHex(hex);
  if (!n) throw new Error(`Invalid colour: ${hex}`);
  const v = parseInt(n.slice(1), 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** OKLab: distances in this space follow perceived colour difference far better than RGB. */
export function rgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Black or white, whichever reads better on the given colour. */
export function contrastText(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  return luminance(r, g, b) > 150 ? "#111111" : "#ffffff";
}

/**
 * Hue and saturation count this much more than lightness when choosing a stone colour.
 * Plain OKLab distance sends a mid grey to a dark blue of similar lightness; a viewer would
 * call silver or black the better stand-in, because a wrong hue is far more noticeable than a
 * wrong shade.
 */
export const HUE_WEIGHT = 2;

/** Squared matching distance between two OKLab colours. */
export function matchDistanceSq(a: readonly number[], b: readonly number[]): number {
  const da = (a[1] - b[1]) * HUE_WEIGHT, db = (a[2] - b[2]) * HUE_WEIGHT;
  return (a[0] - b[0]) ** 2 + da * da + db * db;
}

/**
 * Maps RGB values to the nearest palette entry. Results are memoised per 15-bit colour,
 * so mapping a whole image costs one table lookup per pixel.
 */
export class PaletteMapper {
  private readonly lab: Array<[number, number, number]>;
  private readonly cache = new Int16Array(32768).fill(-1);
  private readonly miss = new Float32Array(32768);

  constructor(readonly palette: readonly StoneColorDef[]) {
    if (palette.length === 0) throw new Error("Select at least one stone colour.");
    if (palette.length > 250) throw new Error("A design can use at most 250 colours.");
    this.lab = palette.map((c) => {
      const { r, g, b } = hexToRgb(c.hex);
      return rgbToOklab(r, g, b);
    });
  }

  nearest(r: number, g: number, b: number): number {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const hit = this.cache[key];
    if (hit >= 0) return hit;
    // Use the centre of the 15-bit bucket so the cached answer is unbiased.
    const [L, A, B] = rgbToOklab((r & 0xf8) | 4, (g & 0xf8) | 4, (b & 0xf8) | 4);
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < this.lab.length; i++) {
      const p = this.lab[i];
      const d = matchDistanceSq([L, A, B], p);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    this.cache[key] = best;
    this.miss[key] = Math.sqrt(bestD);
    return best;
  }

  /** How far a colour is from its nearest palette entry. Small means the stone colour is a good match. */
  mismatch(r: number, g: number, b: number): number {
    this.nearest(r, g, b);
    return this.miss[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)];
  }

  /** Matching distance from a colour to one particular palette entry. */
  distanceTo(r: number, g: number, b: number, index: number): number {
    return Math.sqrt(matchDistanceSq(rgbToOklab(r, g, b), this.lab[index]));
  }
}

/**
 * Picks which palette colours a design should use when the user caps the colour count.
 * Starts from every colour and repeatedly drops the least-used one, re-mapping its pixels
 * to the remaining colours, so similar image colours end up grouped under one stone colour.
 *
 * @param histogram pixel counts per 15-bit RGB bucket (length 32768)
 * @returns indices into `palette` to keep, in palette order
 */
export function reducePalette(histogram: Uint32Array, palette: readonly StoneColorDef[], maxColors: number): number[] {
  let kept = palette.map((_, i) => i);
  const limit = Math.max(1, Math.floor(maxColors));
  for (;;) {
    const mapper = new PaletteMapper(kept.map((i) => palette[i]));
    const usage = new Float64Array(kept.length);
    for (let key = 0; key < histogram.length; key++) {
      const n = histogram[key];
      if (n === 0) continue;
      usage[mapper.nearest(((key >> 10) & 31) << 3, ((key >> 5) & 31) << 3, (key & 31) << 3)] += n;
    }
    // Colours nothing maps to are always dropped; beyond that, drop only while over the cap.
    const unused = kept.filter((_, i) => usage[i] === 0);
    if (unused.length > 0 && unused.length < kept.length) {
      kept = kept.filter((_, i) => usage[i] > 0);
      continue;
    }
    if (kept.length <= limit) return kept;
    let least = 0;
    for (let i = 1; i < kept.length; i++) if (usage[i] < usage[least]) least = i;
    kept = kept.filter((_, i) => i !== least);
  }
}
