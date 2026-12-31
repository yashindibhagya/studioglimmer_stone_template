/**
 * Quantity calculations. Everything here is derived from the stone records themselves:
 * there is no second, stored set of totals that could drift out of step.
 */
import type { Stone, StoneColorDef, StoneSizeDef } from "./types";

export interface CountRow {
  id: string;
  name: string;
  count: number;
  /** Share of the total, 0–100. */
  percent: number;
}
export interface ColorRow extends CountRow {
  hex: string;
}
export interface SizeRow extends CountRow {
  diameterMm: number;
}
export interface ComboRow {
  colorId: string;
  colorName: string;
  hex: string;
  sizeId: string;
  sizeName: string;
  diameterMm: number;
  count: number;
  percent: number;
  purchase: number;
}

export interface DesignStats {
  total: number;
  colorCount: number;
  sizeCount: number;
  byColor: ColorRow[];
  bySize: SizeRow[];
  byCombo: ComboRow[];
  wastagePercent: number;
  /** Sum of the per-combination purchase quantities (each rounded up separately, as they are bought). */
  purchaseTotal: number;
}

/** Required Purchase Quantity = Ceiling(Actual × (1 + Wastage% / 100)). */
export function purchaseQuantity(actual: number, wastagePercent: number): number {
  if (actual <= 0) return 0;
  const w = Math.max(0, wastagePercent);
  // toFixed guards against binary noise such as 110.00000000000001 rounding up to 111.
  return Math.ceil(Number((actual * (1 + w / 100)).toFixed(6)));
}

export function computeStats(
  stones: readonly Stone[],
  sizes: readonly StoneSizeDef[],
  colors: readonly StoneColorDef[],
  wastagePercent = 10,
): DesignStats {
  const colorCounts = new Map<string, number>();
  const sizeCounts = new Map<string, number>();
  const comboCounts = new Map<string, number>();
  let total = 0;
  for (const s of stones) {
    if (!s.active) continue;
    total++;
    colorCounts.set(s.colorId, (colorCounts.get(s.colorId) ?? 0) + 1);
    sizeCounts.set(s.sizeId, (sizeCounts.get(s.sizeId) ?? 0) + 1);
    const key = `${s.colorId}|${s.sizeId}`;
    comboCounts.set(key, (comboCounts.get(key) ?? 0) + 1);
  }
  const pct = (n: number) => (total ? (n / total) * 100 : 0);
  const colorById = new Map(colors.map((c) => [c.id, c]));
  const sizeById = new Map(sizes.map((s) => [s.id, s]));

  const byColor: ColorRow[] = [...colorCounts].map(([id, count]) => ({
    id, count, percent: pct(count), name: colorById.get(id)?.name ?? "Unknown colour", hex: colorById.get(id)?.hex ?? "#888888",
  })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const bySize: SizeRow[] = [...sizeCounts].map(([id, count]) => ({
    id, count, percent: pct(count), name: sizeById.get(id)?.name ?? "Unknown size", diameterMm: sizeById.get(id)?.diameterMm ?? 0,
  })).sort((a, b) => a.diameterMm - b.diameterMm || a.name.localeCompare(b.name));

  const byCombo: ComboRow[] = [...comboCounts].map(([key, count]) => {
    const [colorId, sizeId] = key.split("|");
    const c = colorById.get(colorId), s = sizeById.get(sizeId);
    return {
      colorId, sizeId, count, percent: pct(count),
      colorName: c?.name ?? "Unknown colour", hex: c?.hex ?? "#888888",
      sizeName: s?.name ?? "Unknown size", diameterMm: s?.diameterMm ?? 0,
      purchase: purchaseQuantity(count, wastagePercent),
    };
  }).sort((a, b) => a.colorName.localeCompare(b.colorName) || a.diameterMm - b.diameterMm);

  return {
    total, colorCount: byColor.length, sizeCount: bySize.length, byColor, bySize, byCombo,
    wastagePercent, purchaseTotal: byCombo.reduce((sum, r) => sum + r.purchase, 0),
  };
}
