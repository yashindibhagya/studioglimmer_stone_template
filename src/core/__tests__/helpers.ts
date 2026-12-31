import { createRaster } from "../image/ops";
import type { PlacementSettings, Raster, StoneColorDef, StoneSizeDef } from "../types";
import { DEFAULT_PLACEMENT } from "../types";

export const SIZES: StoneSizeDef[] = [
  { id: "ss6", name: "SS6", diameterMm: 2.0, clearanceMm: 0.2 },
  { id: "ss10", name: "SS10", diameterMm: 2.8, clearanceMm: 0.2 },
  { id: "ss16", name: "SS16", diameterMm: 4.0, clearanceMm: 0.3 },
  { id: "ss20", name: "SS20", diameterMm: 4.7, clearanceMm: 0.3 },
];

export const COLORS: StoneColorDef[] = [
  { id: "black", name: "Jet Black", hex: "#090909" },
  { id: "clear", name: "Crystal Clear", hex: "#f4f6f8" },
  { id: "red", name: "Red", hex: "#c8102e" },
  { id: "blue", name: "Blue", hex: "#1f4fbf" },
];

export function settings(over: Partial<PlacementSettings> = {}): PlacementSettings {
  return { ...DEFAULT_PLACEMENT, detailSensitivity: 0, ...over };
}

export function fillRect(r: Raster, x0: number, y0: number, x1: number, y1: number, c: [number, number, number, number]): void {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) r.data.set(c, (y * r.width + x) * 4);
}

/** Left half red, right half blue, with a black disc in the middle. */
export function testImage(w = 400, h = 300): Raster {
  const r = createRaster(w, h, [200, 16, 46, 255]);
  fillRect(r, w / 2, 0, w, h, [31, 79, 191, 255]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (Math.hypot(x - w / 2, y - h / 2) < h / 4) r.data.set([9, 9, 9, 255], (y * w + x) * 4);
  }
  return r;
}
