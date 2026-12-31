import { describe, expect, it } from "vitest";
import { createRaster } from "../image/ops";
import { minCentreDistance, pairGap } from "../placement/clearance";
import { generatePlacement, PlacementError, suggestSizeRules, type PlacementInput } from "../placement/engine";
import { validateDesign } from "../placement/validate";
import { SpatialIndex } from "../spatial";
import type { Stone } from "../types";
import { fitImageRect, printableArea } from "../units";
import { COLORS, fillRect, settings, SIZES, testImage } from "./helpers";

const canvas = { widthMm: 120, heightMm: 90, marginMm: 5 };

function input(over: Partial<PlacementInput> = {}, s = settings()): PlacementInput {
  const raster = over.raster === undefined ? testImage() : over.raster;
  return {
    raster,
    canvas,
    imageRect: fitImageRect(raster ? raster.width / raster.height : 4 / 3, canvas, "contain"),
    sizes: SIZES,
    palette: COLORS,
    settings: s,
    ...over,
  };
}

/** Brute-force check, independent of the engine's spatial index. */
function assertPhysicallyValid(stones: Stone[], gapFor: (a: Stone, b: Stone) => number) {
  const area = printableArea(canvas);
  for (const s of stones) {
    expect(s.x - s.d / 2).toBeGreaterThanOrEqual(area.x - 1e-6);
    expect(s.y - s.d / 2).toBeGreaterThanOrEqual(area.y - 1e-6);
    expect(s.x + s.d / 2).toBeLessThanOrEqual(area.x + area.w + 1e-6);
    expect(s.y + s.d / 2).toBeLessThanOrEqual(area.y + area.h + 1e-6);
  }
  let worst = Infinity;
  for (let i = 0; i < stones.length; i++) {
    for (let j = i + 1; j < stones.length; j++) {
      const a = stones[i], b = stones[j];
      const slack = Math.hypot(a.x - b.x, a.y - b.y) - minCentreDistance(a.d, b.d, gapFor(a, b));
      if (slack < worst) worst = slack;
    }
  }
  expect(worst).toBeGreaterThanOrEqual(-1e-6);
}

const libraryGap = (a: Stone, b: Stone) => {
  const c = (id: string) => SIZES.find((s) => s.id === id)!.clearanceMm;
  return (c(a.sizeId) + c(b.sizeId)) / 2;
};

describe("clearance rule", () => {
  it("minimum centre distance is r1 + r2 + clearance", () => {
    expect(minCentreDistance(2.8, 4.0, 0.25)).toBeCloseTo(1.4 + 2.0 + 0.25, 10);
  });
  it("never goes negative unless overlap is allowed", () => {
    expect(pairGap({ mode: "fixed", mm: -0.5 }, false, 0, 0)).toBe(0);
    expect(pairGap({ mode: "fixed", mm: -0.5 }, true, 0, 0)).toBe(-0.5);
    expect(pairGap({ mode: "library" }, false, 0.2, 0.4)).toBeCloseTo(0.3, 10);
  });
});

describe("spatial index", () => {
  it("detects collisions using both diameters", () => {
    const idx = new SpatialIndex<{ x: number; y: number; d: number }>(5);
    idx.insert({ x: 10, y: 10, d: 4 });
    expect(idx.collides(13, 10, 2, () => 0, 0)).toBe(false); // exactly touching: 2 + 1
    expect(idx.collides(12.9, 10, 2, () => 0, 0)).toBe(true);
    expect(idx.collides(13, 10, 2, () => 0.2, 0.2)).toBe(true);
    expect(idx.hitTest(11, 10)).not.toBeNull();
    expect(idx.hitTest(20, 20)).toBeNull();
  });
});

describe("placement engine", () => {
  it("places a single stone when only one fits", () => {
    const tiny = { widthMm: 14, heightMm: 14, marginMm: 5 };
    const raster = createRaster(40, 40, [9, 9, 9, 255]);
    const r = generatePlacement({ ...input({ raster }), canvas: tiny, imageRect: fitImageRect(1, tiny, "contain"), settings: settings({ mode: "grid", primarySizeId: "ss16", removeIsolated: false }) });
    expect(r.stones).toHaveLength(1);
    expect(r.stones[0]).toMatchObject({ id: 1, x: 7, y: 7, d: 4, sizeId: "ss16", colorId: "black", active: true });
  });

  it("grid: evenly pitched, in bounds, no overlaps, coordinates in mm", () => {
    const r = generatePlacement(input({}, settings({ mode: "grid", primarySizeId: "ss10" })));
    expect(r.stones.length).toBeGreaterThan(500);
    expect(new Set(r.stones.map((s) => s.sizeId))).toEqual(new Set(["ss10"]));
    assertPhysicallyValid(r.stones, libraryGap);
    const row = r.stones.filter((s) => s.y === r.stones[0].y);
    for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x).toBeCloseTo(3.0, 3); // 2.8 + 0.2
    expect(r.stones.map((s) => s.id)).toEqual(r.stones.map((_, i) => i + 1));
  });

  it("honeycomb packs more stones than a grid", () => {
    const grid = generatePlacement(input({}, settings({ mode: "grid", primarySizeId: "ss10" })));
    const hex = generatePlacement(input({}, settings({ mode: "honeycomb", primarySizeId: "ss10" })));
    expect(hex.stones.length).toBeGreaterThan(grid.stones.length * 1.08);
    assertPhysicallyValid(hex.stones, libraryGap);
  });

  it("maps each region of the image to the right stone colour", () => {
    const r = generatePlacement(input({}, settings({ mode: "honeycomb", primarySizeId: "ss6" })));
    const at = (x: number, y: number) => r.stones.reduce((best, s) => (Math.hypot(s.x - x, s.y - y) < Math.hypot(best.x - x, best.y - y) ? s : best));
    expect(at(20, 45).colorId).toBe("red");
    expect(at(100, 45).colorId).toBe("blue");
    expect(at(60, 45).colorId).toBe("black");
    expect(new Set(r.stones.map((s) => s.colorId))).toEqual(new Set(["red", "blue", "black"]));
  });

  it("mixed: uses several sizes, small ones near edges, and stays physically valid", () => {
    const r = generatePlacement(input({}, settings({ mode: "mixed", sizeMode: "auto" })));
    const used = new Set(r.stones.map((s) => s.sizeId));
    expect(used.size).toBeGreaterThanOrEqual(3);
    assertPhysicallyValid(r.stones, libraryGap);
    // The red/blue border runs down x = 60 mm (outside the disc): big stones keep off it.
    const nearBorder = r.stones.filter((s) => Math.abs(s.x - 60) < 1.6 && (s.y < 20 || s.y > 70));
    expect(nearBorder.length).toBeGreaterThan(10);
    expect(nearBorder.every((s) => s.d <= 2.8)).toBe(true);
    // No stone straddles the border: each sits wholly inside its own colour, in that colour.
    for (const s of r.stones.filter((t) => t.y < 20 || t.y > 70)) {
      expect(Math.abs(s.x - 60)).toBeGreaterThanOrEqual(s.d / 2 - 0.45);
      expect(s.colorId).toBe(s.x < 60 ? "red" : "blue");
    }
    // Open areas get the largest stones.
    expect(r.stones.some((s) => s.sizeId === "ss20" && s.x < 30)).toBe(true);
  });

  it("manual size rules switch sizes off", () => {
    const rules = suggestSizeRules(SIZES).map((r) => ({ ...r, enabled: r.sizeId === "ss6" || r.sizeId === "ss16" }));
    const r = generatePlacement(input({}, settings({ mode: "mixed", sizeMode: "manual", sizeRules: rules })));
    expect(new Set(r.stones.map((s) => s.sizeId))).toEqual(new Set(["ss6", "ss16"]));
    // Automatic mode ignores stored rules.
    const auto = generatePlacement(input({}, settings({ mode: "mixed", sizeMode: "auto", sizeRules: rules })));
    expect(new Set(auto.stones.map((s) => s.sizeId)).has("ss20")).toBe(true);
  });

  it("outline: stones follow the edges only", () => {
    const r = generatePlacement(input({}, settings({ mode: "outline", outlineSizeId: "ss6" })));
    expect(r.stones.length).toBeGreaterThan(40);
    assertPhysicallyValid(r.stones, libraryGap);
    // The image has a disc of radius 20 mm centred at (60, 45) and a vertical border at x = 60.
    const offEdge = r.stones.filter((s) => Math.abs(Math.hypot(s.x - 60, s.y - 45) - 20) > 2 && Math.abs(s.x - 60) > 2);
    expect(offEdge.length / r.stones.length).toBeLessThan(0.05);
  });

  it("detail: outlines plus fill", () => {
    const r = generatePlacement(input({}, settings({ mode: "detail", outlineSizeId: "ss6", primarySizeId: "ss16" })));
    expect(new Set(r.stones.map((s) => s.sizeId))).toEqual(new Set(["ss6", "ss16"]));
    assertPhysicallyValid(r.stones, libraryGap);
  });

  it("respects a custom clearance", () => {
    const tight = generatePlacement(input({}, settings({ mode: "honeycomb", primarySizeId: "ss10", clearance: { mode: "fixed", mm: 0 } })));
    const loose = generatePlacement(input({}, settings({ mode: "honeycomb", primarySizeId: "ss10", clearance: { mode: "fixed", mm: 1 } })));
    expect(loose.stones.length).toBeLessThan(tight.stones.length * 0.7);
    assertPhysicallyValid(loose.stones, () => 1);
    assertPhysicallyValid(tight.stones, () => 0);
  });

  it("lower density means proportionally fewer stones", () => {
    const full = generatePlacement(input({}, settings({ mode: "honeycomb", primarySizeId: "ss10" })));
    const half = generatePlacement(input({}, settings({ mode: "honeycomb", primarySizeId: "ss10", density: 0.5 })));
    expect(half.stones.length / full.stones.length).toBeGreaterThan(0.42);
    expect(half.stones.length / full.stones.length).toBeLessThan(0.58);
  });

  it("stone count follows the physical canvas size, not the pixel size", () => {
    const s = settings({ mode: "grid", primarySizeId: "ss10" });
    const a = generatePlacement(input({ raster: testImage(400, 300) }, s));
    const b = generatePlacement(input({ raster: testImage(800, 600) }, s));
    expect(Math.abs(a.stones.length - b.stones.length) / a.stones.length).toBeLessThan(0.02);
    const big = { widthMm: 240, heightMm: 180, marginMm: 10 };
    const c = generatePlacement({ ...input({}, s), canvas: big, imageRect: fitImageRect(4 / 3, big, "contain") });
    expect(c.stones.length / a.stones.length).toBeGreaterThan(3.7);
    expect(c.stones.length / a.stones.length).toBeLessThan(4.3);
  });

  it("leaves transparent areas and skipped colours empty", () => {
    const raster = testImage();
    fillRect(raster, 0, 0, 200, 300, [0, 0, 0, 0]);
    const r = generatePlacement(input({ raster }, settings({ mode: "grid", primarySizeId: "ss6" })));
    expect(r.stones.every((s) => s.x > 58)).toBe(true);
    const skipped = generatePlacement(input({}, settings({ mode: "grid", primarySizeId: "ss6", skipColorIds: ["black"] })));
    expect(skipped.stones.some((s) => s.colorId === "black")).toBe(false);
    expect(skipped.stones.some((s) => Math.hypot(s.x - 60, s.y - 45) < 18)).toBe(false);
  });

  it("removes isolated stones", () => {
    const raster = createRaster(400, 300, [0, 0, 0, 0]);
    fillRect(raster, 20, 20, 200, 200, [9, 9, 9, 255]);
    fillRect(raster, 340, 240, 350, 250, [9, 9, 9, 255]); // a speck, one stone wide
    const base = settings({ mode: "grid", primarySizeId: "ss10" });
    const kept = generatePlacement(input({ raster }, { ...base, removeIsolated: false }));
    const cleaned = generatePlacement(input({ raster }, base));
    expect(kept.stones.some((s) => s.x > 95)).toBe(true);
    expect(cleaned.stones.some((s) => s.x > 95)).toBe(false);
    expect(cleaned.diagnostics.removedIsolated).toBe(kept.stones.length - cleaned.stones.length);
  });

  it("limits the number of colours", () => {
    const r = generatePlacement(input({}, settings({ mode: "grid", primarySizeId: "ss6", maxColors: 2 })));
    expect(new Set(r.stones.map((s) => s.colorId)).size).toBe(2);
  });

  it("handles grayscale and tiny images", () => {
    const gray = createRaster(60, 40, [128, 128, 128, 255]);
    const r = generatePlacement(input({ raster: gray }, settings({ mode: "honeycomb", primarySizeId: "ss10" })));
    expect(r.stones.length).toBeGreaterThan(100);
    expect(new Set(r.stones.map((s) => s.colorId)).size).toBe(1);
  });

  it("gives meaningful errors", () => {
    expect(() => generatePlacement(input({ sizes: [] }))).toThrow(PlacementError);
    expect(() => generatePlacement(input({ palette: [] }))).toThrow(/colour/);
    expect(() => generatePlacement(input({ raster: null }))).toThrow(/Upload an image/);
    expect(() => generatePlacement({ ...input(), canvas: { widthMm: 0, heightMm: 10, marginMm: 0 } })).toThrow(/Width/);
    expect(() => generatePlacement({ ...input(), raster: { width: 10, height: 10, data: new Uint8ClampedArray(7) } })).toThrow(/could not be read/);
    const huge = { widthMm: 3000, heightMm: 3000, marginMm: 0 };
    expect(() => generatePlacement({ ...input({}, settings({ mode: "grid", primarySizeId: "ss6" })), canvas: huge, imageRect: fitImageRect(4 / 3, huge, "cover") })).toThrow(/roughly/);
    expect(generatePlacement(input({ raster: null }, settings({ mode: "manual" }))).stones).toEqual([]);
  });

  it("reports progress", () => {
    const seen: number[] = [];
    generatePlacement(input(), (p) => seen.push(p.fraction));
    expect(seen.at(-1)).toBe(1);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
  });

  it("generates thousands of stones quickly", () => {
    const big = { widthMm: 300, heightMm: 400, marginMm: 5 };
    const raster = testImage(900, 1200);
    const t = performance.now();
    const r = generatePlacement({ ...input({ raster }, settings({ mode: "mixed", sizeMode: "auto" })), canvas: big, imageRect: fitImageRect(0.75, big, "contain") });
    expect(r.stones.length).toBeGreaterThan(5000);
    expect(performance.now() - t).toBeLessThan(8000);
    const issues = validateDesign(r.stones, SIZES, printableArea(big), settings());
    expect(issues.overlapping.size + issues.tooClose.size + issues.outOfBounds.size).toBe(0);
  });
});

describe("design validation", () => {
  it("flags overlaps, tight spacing and out-of-bounds stones after manual edits", () => {
    const mk = (id: number, x: number, y: number, sizeId = "ss10", d = 2.8): Stone => ({ id, x, y, d, sizeId, colorId: "red", rotation: 0, active: true });
    const stones = [mk(1, 20, 20), mk(2, 22, 20), mk(3, 40, 20), mk(4, 42.9, 20), mk(5, 5.5, 50), mk(6, 60, 60), { ...mk(7, 60, 60), active: false }];
    const issues = validateDesign(stones, SIZES, printableArea(canvas), settings());
    expect([...issues.overlapping].sort()).toEqual([1, 2]);
    expect([...issues.tooClose].sort()).toEqual([1, 2, 3, 4]);
    expect([...issues.outOfBounds]).toEqual([5]);
  });
});
