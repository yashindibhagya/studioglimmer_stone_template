import { describe, expect, it } from "vitest";
import { computeCost, DEFAULT_COSTS } from "../cost";
import { compareWithInventory, type InventoryRow } from "../inventory";
import { generatePlacement } from "../placement/engine";
import { computeStats, purchaseQuantity } from "../stats";
import type { Stone } from "../types";
import { fitImageRect } from "../units";
import { COLORS, settings, SIZES, testImage } from "./helpers";

const mk = (id: number, colorId: string, sizeId: string, active = true): Stone => ({ id, x: id, y: 0, d: 2, sizeId, colorId, rotation: 0, active });

describe("quantities", () => {
  const stones = [mk(1, "black", "ss6"), mk(2, "black", "ss6"), mk(3, "black", "ss10"), mk(4, "red", "ss10"), mk(5, "red", "ss10", false)];
  const stats = computeStats(stones, SIZES, COLORS, 10);

  it("counts only active stones", () => {
    expect(stats.total).toBe(4);
    expect(stats.colorCount).toBe(2);
    expect(stats.sizeCount).toBe(2);
  });
  it("breaks down by colour, size and combination from the same records", () => {
    expect(stats.byColor.map((r) => [r.id, r.count])).toEqual([["black", 3], ["red", 1]]);
    expect(stats.bySize.map((r) => [r.id, r.count])).toEqual([["ss6", 2], ["ss10", 2]]);
    expect(stats.byCombo.map((r) => [r.colorId, r.sizeId, r.count])).toEqual([["black", "ss6", 2], ["black", "ss10", 1], ["red", "ss10", 1]]);
    expect(stats.byColor[0].percent).toBe(75);
  });
  it("every breakdown sums to the total, for a generated design too", () => {
    const canvas = { widthMm: 120, heightMm: 90, marginMm: 5 };
    const { stones: generated } = generatePlacement({ raster: testImage(), canvas, imageRect: fitImageRect(4 / 3, canvas, "contain"), sizes: SIZES, palette: COLORS, settings: settings({ mode: "mixed", sizeMode: "auto" }) });
    generated[0].active = false;
    const s = computeStats(generated, SIZES, COLORS);
    const sum = (rows: { count: number }[]) => rows.reduce((a, r) => a + r.count, 0);
    expect(s.total).toBe(generated.length - 1);
    expect(sum(s.byColor)).toBe(s.total);
    expect(sum(s.bySize)).toBe(s.total);
    expect(sum(s.byCombo)).toBe(s.total);
    expect(s.byColor.reduce((a, r) => a + r.percent, 0)).toBeCloseTo(100, 6);
  });
});

describe("wastage", () => {
  it("Ceiling(actual x (1 + wastage / 100))", () => {
    expect(purchaseQuantity(1000, 10)).toBe(1100);
    expect(purchaseQuantity(100, 10)).toBe(110); // not 111 from float noise
    expect(purchaseQuantity(4250, 10)).toBe(4675);
    expect(purchaseQuantity(101, 10)).toBe(112);
    expect(purchaseQuantity(333, 12.5)).toBe(375);
    expect(purchaseQuantity(50, 0)).toBe(50);
    expect(purchaseQuantity(0, 10)).toBe(0);
  });
});

describe("inventory comparison", () => {
  const stones = [...Array.from({ length: 1000 }, (_, i) => mk(i + 1, "black", "ss10")), ...Array.from({ length: 500 }, (_, i) => mk(2000 + i, "clear", "ss10"))];
  const stats = computeStats(stones, SIZES, COLORS, 10);
  const inventory: InventoryRow[] = [
    { id: "a", stoneColorId: "black", stoneSizeId: "ss10", availableQuantity: 1200, unitCost: 0.5, packQuantity: 144, supplier: "A" },
    { id: "b", stoneColorId: "clear", stoneSizeId: "ss10", availableQuantity: 300, unitCost: 0.8, packQuantity: 144, supplier: "B" },
  ];
  const req = compareWithInventory(stats.byCombo, inventory);
  const row = (c: string) => req.rows.find((r) => r.colorId === c)!;

  it("reports shortages against what the design needs", () => {
    expect(row("black")).toMatchObject({ count: 1000, available: 1200, shortage: 0, additional: 0, packs: 0 });
    expect(row("clear")).toMatchObject({ count: 500, purchase: 550, available: 300, shortage: 200, additional: 250, packs: 2, buyQuantity: 288 });
    expect(row("clear").purchaseCost).toBeCloseTo(288 * 0.8, 10);
    expect(req.totalShortage).toBe(200);
  });
  it("treats combinations missing from inventory as zero stock", () => {
    const none = compareWithInventory(stats.byCombo, []);
    expect(none.totalShortage).toBe(1500);
    expect(none.missingCosts).toBe(true);
  });
  it("does not change the inventory", () => {
    expect(inventory[0].availableQuantity).toBe(1200);
  });
});

describe("cost calculation", () => {
  const rows = [{ count: 1000, purchase: 1100, unitCost: 0.5 }, { count: 500, purchase: 550, unitCost: 0.8 }];
  const cost = computeCost(rows, { ...DEFAULT_COSTS, canvas: 800, glue: 150, otherMaterials: 50, packaging: 100, labour: 2000, delivery: 400, markupPercent: 50 });
  it("adds up materials and production", () => {
    expect(cost.stoneCost).toBeCloseTo(900, 10);
    expect(cost.wastageCost).toBeCloseTo(90, 10);
    expect(cost.materialCost).toBeCloseTo(900 + 90 + 800 + 150 + 50 + 100, 10);
    expect(cost.productionCost).toBeCloseTo(2090 + 2400, 10);
    expect(cost.costPerStone).toBeCloseTo(4490 / 1500, 10);
  });
  it("derives price, profit and margin", () => {
    expect(cost.suggestedPrice).toBeCloseTo(6735, 10);
    expect(cost.profit).toBeCloseTo(2245, 10);
    expect(cost.marginPercent).toBeCloseTo((2245 / 6735) * 100, 10);
    const fixed = computeCost(rows, { ...DEFAULT_COSTS, sellingPrice: 2000 });
    expect(fixed.sellingPrice).toBe(2000);
    expect(fixed.profit).toBeCloseTo(2000 - 990, 10);
  });
  it("is zero-safe", () => {
    const empty = computeCost([], DEFAULT_COSTS);
    expect(empty.costPerStone).toBe(0);
    expect(empty.marginPercent).toBe(0);
  });
});
