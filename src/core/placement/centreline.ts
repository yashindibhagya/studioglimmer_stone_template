/**
 * Finds the parts of the artwork that are too narrow to fill with rows of stones (lettering,
 * line art, frames) and reduces each to its centre line, so the engine can string a single
 * row of stones along it. Filling such strokes from a lattice breaks them up, because the
 * lattice rows do not line up with the strokes.
 */
import { distanceToMask, EMPTY, type Analysis } from "./analysis";
import { traceChains, type Chain } from "./outline";

export interface ThinStroke {
  /** Palette index the stroke is drawn in. */
  label: number;
  /** Centre line in pixels (x0, y0, x1, y1, …). */
  chain: Chain;
  /** Typical stroke width in millimetres. */
  widthMm: number;
  lengthMm: number;
  /** Longest side of the separate shape (for example the letter) this stroke is part of, in millimetres. Infinity when unknown. */
  shapeMm: number;
}

export interface ThinFeatures {
  /** Strokes to follow, most important first: foreground colours before the background, long before short. */
  strokes: ThinStroke[];
  /** Separate shapes too small to be recognisable at this stone size (for example small lettering). */
  tinyShapes: number;
  /** Typical height of those shapes, in millimetres. */
  tinyShapeMm: number;
  /**
   * For every pixel, how far inside its own colour region it is, in millimetres: the largest
   * stone radius that fits there without touching another colour. 0 on empty pixels.
   */
  depthMm: Float32Array;
  /** 1 where the pixel belongs to a thin stroke rather than to the body of a region. */
  thin: Uint8Array;
  /** Palette indices that occur, smallest area first. The last one is the background. */
  order: number[];
}

/**
 * @param maxWidthMm strokes narrower than this are followed along their centre
 * @param smallestMm diameter of the smallest stone in use
 */
export function findThinFeatures(a: Analysis, maxWidthMm: number, smallestMm: number): ThinFeatures {
  const { width: w, height: h, labels } = a;
  const n = w * h;
  const px = a.mapper.pxPerMm;
  const radius = (maxWidthMm / 2) * px;

  const area = new Uint32Array(a.palette.length);
  for (let i = 0; i < n; i++) if (labels[i] !== EMPTY && a.solid[i]) area[labels[i]]++;
  // Smallest colour first: details win over the background when both want the same spot.
  const order = [...area.keys()].filter((l) => area[l] > 0).sort((x, y) => area[x] - area[y]);
  const background = order[order.length - 1];

  const strokes: ThinStroke[] = [];
  const tinySizes: number[] = [];
  const outside = new Uint8Array(n);
  const core = new Uint8Array(n);
  const thin = new Uint8Array(n);
  const depthMm = new Float32Array(n);
  const thinAll = new Uint8Array(n);
  const shapeSize = new Float32Array(n);

  for (const label of order) {
    // Half-width at every pixel of this colour: distance to the nearest pixel of another colour.
    for (let i = 0; i < n; i++) outside[i] = labels[i] === label ? 0 : 1;
    const inner = distanceToMask(outside, w, h);
    // The edge of the image is a boundary too. Distances run between pixel centres, so the
    // real edge of the region is half a pixel nearer.
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        if (labels[i] !== label) continue;
        const v = Math.min(inner[i], x + 1, y + 1, w - x, h - y);
        inner[i] = v;
        depthMm[i] = Math.max(0, v - 0.5) / px;
      }
    }
    // Morphological opening: whatever a disc of the given radius cannot reach is "thin".
    let anyCore = false;
    for (let i = 0; i < n; i++) {
      core[i] = labels[i] === label && inner[i] >= radius ? 1 : 0;
      if (core[i]) anyCore = true;
    }
    const toCore = anyCore ? distanceToMask(core, w, h) : null;
    let any = false;
    for (let i = 0; i < n; i++) {
      thin[i] = labels[i] === label && (!toCore || toCore[i] > radius + 0.75) ? 1 : 0;
      if (thin[i]) { any = true; thinAll[i] = 1; }
    }
    if (label !== background && order.length > 1) measureTinyShapes(labels, label, w, h, px, smallestMm, tinySizes, shapeSize);
    if (!any) continue;

    skeletonise(thin, w, h);
    const found: ThinStroke[] = [];
    for (const chain of traceChains(thin, w, h, 1)) {
      const points = chain.length / 2;
      let length = 0, widest = 0, attached = false;
      const widths: number[] = [];
      for (let k = 0; k < points; k++) {
        const i = Math.floor(chain[k * 2 + 1]) * w + Math.floor(chain[k * 2]);
        widths.push(inner[i]);
        widest = Math.max(widest, inner[i]);
        if (toCore && toCore[i] <= radius + 2.5) attached = true;
        if (k > 0) length += Math.hypot(chain[k * 2] - chain[k * 2 - 2], chain[k * 2 + 1] - chain[k * 2 - 1]);
      }
      const lengthMm = length / px;
      // Distances run to the centre of the nearest outside pixel, so a 1-pixel line has half-width 1.
      widths.sort((x, y) => x - y);
      const widthMm = Math.max(1, 2 * widths[widths.length >> 1] - 1) / px;
      // Left-overs where the opening rounded a corner of a wide shape: not strokes.
      // A square corner leaves a sliver about a fifth of the width limit long.
      if (attached && lengthMm < Math.max(0.75 * smallestMm, 0.35 * maxWidthMm)) continue;
      // Specks and stubs of hairline: noise.
      if (lengthMm < 2 * smallestMm && (2 * widest - 1) / px < 0.2 * smallestMm) continue;
      const mid = points >> 1;
      const shape = shapeSize[Math.floor(chain[mid * 2 + 1]) * w + Math.floor(chain[mid * 2])];
      found.push({ label, chain, widthMm, lengthMm, shapeMm: shape > 0 ? shape : Infinity });
    }
    found.sort((x, y) => y.lengthMm - x.lengthMm);
    strokes.push(...found);
  }

  tinySizes.sort((x, y) => x - y);
  return { strokes, tinyShapes: tinySizes.length, tinyShapeMm: tinySizes.length ? tinySizes[tinySizes.length >> 1] : 0, depthMm, thin: thinAll, order };
}

/**
 * Measures each separate shape of one colour: writes its longest side (mm) to `sizes` for every
 * pixel of the shape, and records the shapes that are too small to read in stones.
 */
function measureTinyShapes(labels: Uint8Array, label: number, w: number, h: number, px: number, smallestMm: number, out: number[], sizes: Float32Array): void {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const limit = 3.2 * smallestMm * px;
  for (let start = 0; start < labels.length; start++) {
    if (labels[start] !== label || seen[start]) continue;
    let minX = w, maxX = 0, minY = h, maxY = 0, count = 0;
    const members: number[] = [];
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w, y = (i / w) | 0;
      count++;
      members.push(i);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (labels[j] === label && !seen[j]) { seen[j] = 1; stack.push(j); }
        }
      }
    }
    const size = Math.max(maxX - minX + 1, maxY - minY + 1);
    for (const i of members) sizes[i] = size / px;
    // Bigger than a speck, smaller than about three stones across.
    if (count >= 6 && size >= 0.5 * smallestMm * px && size < limit) out.push(size / px);
  }
}

/** Zhang-Suen thinning, in place: reduces every shape in the mask to a one-pixel-wide centre line. */
export function skeletonise(mask: Uint8Array, w: number, h: number): void {
  let active: number[] = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) active.push(i);
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? mask[y * w + x] : 0);
  const remove: number[] = [];
  for (let changed = true; changed; ) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      remove.length = 0;
      for (const i of active) {
        if (!mask[i]) continue;
        const x = i % w, y = (i / w) | 0;
        const p2 = at(x, y - 1), p3 = at(x + 1, y - 1), p4 = at(x + 1, y), p5 = at(x + 1, y + 1);
        const p6 = at(x, y + 1), p7 = at(x - 1, y + 1), p8 = at(x - 1, y), p9 = at(x - 1, y - 1);
        const neighbours = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (neighbours < 2 || neighbours > 6) continue;
        const transitions =
          (!p2 && p3 ? 1 : 0) + (!p3 && p4 ? 1 : 0) + (!p4 && p5 ? 1 : 0) + (!p5 && p6 ? 1 : 0) +
          (!p6 && p7 ? 1 : 0) + (!p7 && p8 ? 1 : 0) + (!p8 && p9 ? 1 : 0) + (!p9 && p2 ? 1 : 0);
        if (transitions !== 1) continue;
        if (pass === 0 ? p2 * p4 * p6 === 0 && p4 * p6 * p8 === 0 : p2 * p4 * p8 === 0 && p2 * p6 * p8 === 0) remove.push(i);
      }
      if (remove.length) {
        changed = true;
        for (const i of remove) mask[i] = 0;
      }
    }
    if (changed) active = active.filter((i) => mask[i]);
  }
}
