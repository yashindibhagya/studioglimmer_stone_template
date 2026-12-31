import { describe, expect, it } from "vitest";
import { boxBlur, createRaster } from "../image/ops";
import { analyseImage } from "../placement/analysis";
import { findThinFeatures, skeletonise } from "../placement/centreline";
import { generatePlacement } from "../placement/engine";
import type { Raster } from "../types";
import { PixelMapper } from "../units";
import { fillRect, settings } from "./helpers";

const SIZES = [
  { id: "ss6", name: "SS6", diameterMm: 2, clearanceMm: 0.2 },
  { id: "ss10", name: "SS10", diameterMm: 2.8, clearanceMm: 0.2 },
];
const PALETTE = [
  { id: "black", name: "Jet Black", hex: "#0a0a0a" },
  { id: "gold", name: "Gold", hex: "#d4a437" },
  { id: "clear", name: "Crystal Clear", hex: "#f2f5f7" },
];
const BLACK: [number, number, number, number] = [10, 10, 10, 255];

/** 100 x 60 mm at 5 px/mm: white, with a 1.4 mm black "L" stroke and a soft (anti-aliased) edge. */
function lineArt(): Raster {
  const img = createRaster(500, 300, [255, 255, 255, 255]);
  fillRect(img, 100, 50, 107, 250, BLACK); // vertical stroke, x = 20..21.4 mm
  fillRect(img, 100, 243, 400, 250, BLACK); // horizontal stroke, y = 48.6..50 mm
  return boxBlur(img, 1);
}
const canvas = { widthMm: 100, heightMm: 60, marginMm: 0 };
const run = (over = {}) =>
  generatePlacement({ raster: lineArt(), canvas, imageRect: { x: 0, y: 0, w: 100, h: 60 }, sizes: SIZES, palette: PALETTE, settings: settings({ mode: "mixed", maxColors: 3, ...over }) });

describe("thin lines", () => {
  it("skeletonise reduces a thick bar to a one-pixel line of about the same length", () => {
    const w = 40, h = 20, mask = new Uint8Array(w * h);
    for (let y = 8; y < 13; y++) for (let x = 5; x < 35; x++) mask[y * w + x] = 1;
    skeletonise(mask, w, h);
    const left = [...mask.keys()].filter((i) => mask[i]);
    expect(left.length).toBeGreaterThan(20);
    expect(left.length).toBeLessThan(31);
    expect(new Set(left.map((i) => (i / w) | 0)).size).toBe(1);
  });

  it("finds the strokes of line art, with their width", () => {
    const raster = lineArt();
    const mapper = new PixelMapper(raster.width, raster.height, { x: 0, y: 0, w: 100, h: 60 });
    const a = analyseImage(raster, mapper, PALETTE, { maxColors: 3, skipColorIds: [], detailSensitivity: 0, smallestDiameterMm: 2 });
    const black = a.palette.findIndex((c) => c.id === "black");
    const strokes = findThinFeatures(a, 3.2, 2).strokes.filter((s) => s.label === black);
    expect(strokes.length).toBeGreaterThanOrEqual(1);
    expect(strokes.reduce((sum, s) => sum + s.lengthMm, 0)).toBeGreaterThan(90); // 40 + 60 mm of stroke
    for (const s of strokes) {
      expect(s.widthMm).toBeGreaterThan(0.8);
      expect(s.widthMm).toBeLessThan(2.2);
    }
  });

  it("never invents a third colour along the soft border between two colours", () => {
    // Black fading into white passes through grey, which is nearer to gold than to either.
    expect(run().stones.filter((s) => s.colorId === "gold")).toHaveLength(0);
    expect(run({ followLines: false }).stones.filter((s) => s.colorId === "gold")).toHaveLength(0);
  });

  it("strings one continuous row of black stones along each stroke", () => {
    const result = run();
    const black = result.stones.filter((s) => s.colorId === "black");
    expect(result.diagnostics.lineStones).toBeGreaterThan(30);
    // Vertical stroke: centred on x = 20.7 mm, from y = 10 to 50 mm, with no gap wider than one pitch.
    const column = black.filter((s) => s.y < 46 && Math.abs(s.x - 20.7) < 0.5).sort((a, b) => a.y - b.y);
    expect(column.length).toBeGreaterThanOrEqual(15);
    expect(column[0].y).toBeLessThan(12.5);
    for (let i = 1; i < column.length; i++) expect(column[i].y - column[i - 1].y).toBeLessThan(2.2 * 1.35);
    // Horizontal stroke, likewise.
    const row = black.filter((s) => s.x > 24 && Math.abs(s.y - 49.3) < 0.5).sort((a, b) => a.x - b.x);
    expect(row.length).toBeGreaterThanOrEqual(22);
    expect(row[row.length - 1].x).toBeGreaterThan(77);
    for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x).toBeLessThan(2.2 * 1.35);
    // Every black stone sits on a stroke, not scattered around it.
    for (const s of black) expect(Math.abs(s.x - 20.7) < 1.2 || Math.abs(s.y - 49.3) < 1.2).toBe(true);
  });

  it("keeps all spacing rules and can be switched off", () => {
    const on = run(), off = run({ followLines: false });
    expect(off.diagnostics.lineStones).toBe(0);
    for (const res of [on, off]) {
      for (let i = 0; i < res.stones.length; i++) {
        for (let j = i + 1; j < res.stones.length; j++) {
          const a = res.stones[i], b = res.stones[j];
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.d / 2 + b.d / 2 + 0.2 - 1e-6);
        }
      }
    }
  });

  it("warns when details are too small to read at the chosen stone size", () => {
    const img = createRaster(500, 300, [255, 255, 255, 255]);
    for (let k = 0; k < 6; k++) fillRect(img, 60 + k * 40, 100, 75 + k * 40, 118, BLACK); // six 3 x 3.6 mm marks
    const res = generatePlacement({ raster: img, canvas, imageRect: { x: 0, y: 0, w: 100, h: 60 }, sizes: SIZES, palette: PALETTE, settings: settings({ mode: "mixed", maxColors: 3 }) });
    expect(res.warnings.join(" ")).toMatch(/6 small details/);
    expect(run().warnings).toHaveLength(0);
  });
});
