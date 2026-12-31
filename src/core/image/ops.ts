/**
 * Pure pixel operations on RGBA rasters. No DOM, so they run unchanged in the browser,
 * in a Web Worker and in tests. Every function returns a new raster: the source is never modified.
 */
import type { ImageAdjustments, Raster, Rect } from "../types";

export function createRaster(width: number, height: number, fill?: [number, number, number, number]): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  if (fill) for (let i = 0; i < data.length; i += 4) data.set(fill, i);
  return { width, height, data };
}

export function cloneRaster(r: Raster): Raster {
  return { width: r.width, height: r.height, data: new Uint8ClampedArray(r.data) };
}

export function assertRaster(r: Raster): void {
  if (!Number.isInteger(r.width) || !Number.isInteger(r.height) || r.width <= 0 || r.height <= 0) {
    throw new Error("The image has no pixels.");
  }
  if (r.data.length !== r.width * r.height * 4) throw new Error("The image data is corrupt.");
}

/**
 * The part of the image that is not transparent, as fractions of its width and height.
 * Null when nothing would be trimmed, or when the whole image is transparent.
 */
export function contentBounds(src: Raster, minAlpha = 16): Rect | null {
  const { width: w, height: h, data } = src;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0, i = 3; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      if (data[i] < minAlpha) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0 || (x0 === 0 && y0 === 0 && x1 === w - 1 && y1 === h - 1)) return null;
  return { x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h };
}

export function crop(src: Raster, rect: Rect): Raster {
  const x0 = Math.max(0, Math.min(src.width - 1, Math.round(rect.x * src.width)));
  const y0 = Math.max(0, Math.min(src.height - 1, Math.round(rect.y * src.height)));
  const w = Math.max(1, Math.min(src.width - x0, Math.round(rect.w * src.width)));
  const h = Math.max(1, Math.min(src.height - y0, Math.round(rect.h * src.height)));
  const out = createRaster(w, h);
  for (let y = 0; y < h; y++) {
    const start = ((y0 + y) * src.width + x0) * 4;
    out.data.set(src.data.subarray(start, start + w * 4), y * w * 4);
  }
  return out;
}

export function rotate(src: Raster, degrees: 0 | 90 | 180 | 270): Raster {
  if (degrees === 0) return cloneRaster(src);
  const { width: w, height: h } = src;
  const out = degrees === 180 ? createRaster(w, h) : createRaster(h, w);
  const s = new Uint32Array(src.data.buffer, src.data.byteOffset, w * h);
  const d = new Uint32Array(out.data.buffer);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let i: number;
      if (degrees === 90) i = x * h + (h - 1 - y);
      else if (degrees === 180) i = (h - 1 - y) * w + (w - 1 - x);
      else i = (w - 1 - x) * h + y;
      d[i] = s[y * w + x];
    }
  }
  return out;
}

/** Area-averaging when shrinking, bilinear when enlarging. Colour is alpha-weighted. */
export function resize(src: Raster, width: number, height: number): Raster {
  width = Math.max(1, Math.round(width));
  height = Math.max(1, Math.round(height));
  if (width === src.width && height === src.height) return cloneRaster(src);
  const out = createRaster(width, height);
  const sx = src.width / width;
  const sy = src.height / height;
  const s = src.data;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      if (sx > 1 || sy > 1) {
        const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.min(src.width, Math.ceil((x + 1) * sx)));
        const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.min(src.height, Math.ceil((y + 1) * sy)));
        for (let yy = y0; yy < y1; yy++) {
          for (let xx = x0; xx < x1; xx++) {
            const i = (yy * src.width + xx) * 4;
            const al = s[i + 3];
            r += s[i] * al; g += s[i + 1] * al; b += s[i + 2] * al; a += al; n++;
          }
        }
      } else {
        const fx = Math.min(src.width - 1, Math.max(0, (x + 0.5) * sx - 0.5));
        const fy = Math.min(src.height - 1, Math.max(0, (y + 0.5) * sy - 0.5));
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const x1 = Math.min(src.width - 1, x0 + 1), y1 = Math.min(src.height - 1, y0 + 1);
        const tx = fx - x0, ty = fy - y0;
        const taps: Array<[number, number, number]> = [
          [x0, y0, (1 - tx) * (1 - ty)], [x1, y0, tx * (1 - ty)], [x0, y1, (1 - tx) * ty], [x1, y1, tx * ty],
        ];
        for (const [xx, yy, wgt] of taps) {
          const i = (yy * src.width + xx) * 4;
          const al = s[i + 3] * wgt;
          r += s[i] * al; g += s[i + 1] * al; b += s[i + 2] * al; a += al;
        }
        n = 1;
      }
      const o = (y * width + x) * 4;
      if (a > 0) {
        out.data[o] = r / a; out.data[o + 1] = g / a; out.data[o + 2] = b / a;
      }
      out.data[o + 3] = a / n;
    }
  }
  return out;
}

/** brightness and contrast are -100..100; 0 leaves the image unchanged. */
export function brightnessContrast(src: Raster, brightness: number, contrast: number): Raster {
  const out = cloneRaster(src);
  const offset = (brightness / 100) * 255;
  const c = Math.max(-100, Math.min(100, contrast)) * 2.55;
  const factor = (259 * (c + 255)) / (255 * (259 - c));
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = factor * (v - 128) + 128 + offset;
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]];
  }
  return out;
}

export function grayscale(src: Raster): Raster {
  const out = cloneRaster(src);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  return out;
}

export function invert(src: Raster): Raster {
  const out = cloneRaster(src);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2];
  }
  return out;
}

/** Pixels at or above the level become white, the rest black. */
export function threshold(src: Raster, level: number): Raster {
  const out = cloneRaster(src);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] >= level ? 255 : 0;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  return out;
}

/** Luminance as floats, with transparent pixels treated as white. */
export function luminanceMap(src: Raster): Float32Array {
  const n = src.width * src.height;
  const out = new Float32Array(n);
  const d = src.data;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = d[p + 3] / 255;
    out[i] = (0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]) * a + 255 * (1 - a);
  }
  return out;
}

/** Sobel gradient magnitude of a single-channel map. */
export function sobelMagnitude(map: Float32Array, width: number, height: number, direction?: Float32Array): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const tl = map[i - width - 1], tc = map[i - width], tr = map[i - width + 1];
      const ml = map[i - 1], mr = map[i + 1];
      const bl = map[i + width - 1], bc = map[i + width], br = map[i + width + 1];
      const gx = tr + 2 * mr + br - tl - 2 * ml - bl;
      const gy = bl + 2 * bc + br - tl - 2 * tc - tr;
      out[i] = Math.hypot(gx, gy);
      if (direction) direction[i] = Math.atan2(gy, gx);
    }
  }
  return out;
}

/** Dark edge lines on a white background, ready to be traced with stones. */
export function edgeDetect(src: Raster): Raster {
  const mag = sobelMagnitude(luminanceMap(src), src.width, src.height);
  const out = createRaster(src.width, src.height);
  for (let i = 0, p = 0; i < mag.length; i++, p += 4) {
    const v = 255 - Math.min(255, mag[i] * 0.6);
    out.data[p] = out.data[p + 1] = out.data[p + 2] = v;
    out.data[p + 3] = src.data[p + 3];
  }
  return out;
}

/** Separable box blur of the colour channels (alpha-weighted). Radius is in pixels. */
export function boxBlur(src: Raster, radius: number): Raster {
  const r = Math.round(radius);
  if (r < 1) return cloneRaster(src);
  const { width: w, height: h } = src;
  const acc = new Float32Array(w * h * 4);
  const tmp = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const a = src.data[i * 4 + 3];
    acc[i * 4] = src.data[i * 4] * a; acc[i * 4 + 1] = src.data[i * 4 + 1] * a;
    acc[i * 4 + 2] = src.data[i * 4 + 2] * a; acc[i * 4 + 3] = a;
  }
  const pass = (from: Float32Array, to: Float32Array, len: number, lines: number, step: number, lineStep: number) => {
    for (let l = 0; l < lines; l++) {
      for (let c = 0; c < 4; c++) {
        const base = l * lineStep + c;
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += from[base + Math.min(len - 1, Math.max(0, k)) * step];
        for (let k = 0; k < len; k++) {
          to[base + k * step] = sum / (2 * r + 1);
          sum += from[base + Math.min(len - 1, k + r + 1) * step] - from[base + Math.max(0, k - r) * step];
        }
      }
    }
  };
  pass(acc, tmp, w, h, 4, w * 4);
  pass(tmp, acc, h, w, w * 4, 4);
  const out = createRaster(w, h);
  for (let i = 0; i < w * h; i++) {
    const a = acc[i * 4 + 3];
    if (a > 0.5) {
      out.data[i * 4] = acc[i * 4] / a; out.data[i * 4 + 1] = acc[i * 4 + 1] / a; out.data[i * 4 + 2] = acc[i * 4 + 2] / a;
    }
    // Alpha keeps its original hard edge so the artwork outline does not shrink.
    out.data[i * 4 + 3] = src.data[i * 4 + 3];
  }
  return out;
}

/**
 * Makes the background transparent by flood-filling inwards from the image border.
 * The background colour is taken from the border pixels, so enclosed areas of the same
 * colour inside the subject are kept. tolerance is 0..100.
 */
export function removeBackground(src: Raster, tolerance: number): Raster {
  const { width: w, height: h } = src;
  const out = cloneRaster(src);
  const d = out.data;
  // Most common border colour (5 bits per channel).
  const counts = new Map<number, number>();
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);
  let bgKey = 0, bgCount = 0;
  for (const i of border) {
    if (d[i * 4 + 3] < 128) continue;
    const key = ((d[i * 4] >> 3) << 10) | ((d[i * 4 + 1] >> 3) << 5) | (d[i * 4 + 2] >> 3);
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (n > bgCount) { bgCount = n; bgKey = key; }
  }
  if (bgCount === 0) return out;
  const br = (((bgKey >> 10) & 31) << 3) | 4, bg = (((bgKey >> 5) & 31) << 3) | 4, bb = ((bgKey & 31) << 3) | 4;
  const limit = (Math.max(0, Math.min(100, tolerance)) / 100) * 441.7;
  const limitSq = limit * limit + 48; // +48 covers the 5-bit rounding of the background colour
  const isBg = (i: number) => {
    if (d[i * 4 + 3] < 128) return true;
    const dr = d[i * 4] - br, dg = d[i * 4 + 1] - bg, db = d[i * 4 + 2] - bb;
    return dr * dr + dg * dg + db * db <= limitSq;
  };
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (const i of border) if (!seen[i] && isBg(i)) { seen[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop()!;
    d[i * 4 + 3] = 0;
    const x = i % w;
    if (x > 0 && !seen[i - 1] && isBg(i - 1)) { seen[i - 1] = 1; stack.push(i - 1); }
    if (x < w - 1 && !seen[i + 1] && isBg(i + 1)) { seen[i + 1] = 1; stack.push(i + 1); }
    if (i >= w && !seen[i - w] && isBg(i - w)) { seen[i - w] = 1; stack.push(i - w); }
    if (i < w * (h - 1) && !seen[i + w] && isBg(i + w)) { seen[i + w] = 1; stack.push(i + w); }
  }
  return out;
}

/** Rotation and crop: the geometric part of image preparation. */
export function applyGeometry(src: Raster, adj: Pick<ImageAdjustments, "rotation" | "crop">): Raster {
  let r = adj.rotation ? rotate(src, adj.rotation) : src;
  if (adj.crop) r = crop(r, adj.crop);
  return r === src ? cloneRaster(src) : r;
}

/** The tonal part of image preparation, applied in a fixed, documented order. */
export function applyTone(src: Raster, adj: ImageAdjustments): Raster {
  assertRaster(src);
  let r = src;
  if (adj.removeBackground) r = removeBackground(r, adj.backgroundTolerance);
  if (adj.grayscale) r = grayscale(r);
  if (adj.brightness !== 0 || adj.contrast !== 0) r = brightnessContrast(r, adj.brightness, adj.contrast);
  if (adj.invert) r = invert(r);
  if (adj.edgeDetect) r = edgeDetect(r);
  if (adj.threshold !== null) r = threshold(r, adj.threshold);
  return r === src ? cloneRaster(src) : r;
}

export function applyAdjustments(src: Raster, adj: ImageAdjustments): Raster {
  return applyTone(applyGeometry(src, adj), adj);
}
