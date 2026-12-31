import type { ClearanceRule, PlacementSettings, StoneSizeDef } from "../types";

/**
 * Edge-to-edge gap required between two stones.
 * `library` averages the two sizes' own clearances; `fixed` uses one value for every pair.
 * Unless overlap is explicitly allowed the gap is never negative, so stones cannot overlap.
 */
export function pairGap(rule: ClearanceRule, allowOverlap: boolean, clearanceA: number, clearanceB: number): number {
  const gap = rule.mode === "fixed" ? rule.mm : (clearanceA + clearanceB) / 2;
  return allowOverlap ? gap : Math.max(0, gap);
}

/** Minimum centre-to-centre distance: r1 + r2 + required clearance. */
export function minCentreDistance(d1: number, d2: number, gap: number): number {
  return d1 / 2 + d2 / 2 + gap;
}

export class ClearanceTable {
  private readonly byId = new Map<string, number>();
  readonly maxGap: number;
  constructor(sizes: readonly StoneSizeDef[], private readonly settings: Pick<PlacementSettings, "clearance" | "allowOverlap">) {
    let max = 0;
    for (const s of sizes) {
      this.byId.set(s.id, s.clearanceMm);
      max = Math.max(max, s.clearanceMm);
    }
    this.maxGap = settings.clearance.mode === "fixed" ? Math.max(0, settings.clearance.mm) : max;
  }
  gap(sizeIdA: string, sizeIdB: string): number {
    return pairGap(this.settings.clearance, this.settings.allowOverlap, this.byId.get(sizeIdA) ?? 0, this.byId.get(sizeIdB) ?? 0);
  }
}
