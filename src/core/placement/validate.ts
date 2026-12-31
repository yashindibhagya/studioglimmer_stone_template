import { SpatialIndex } from "../spatial";
import type { PlacementSettings, Rect, Stone, StoneSizeDef } from "../types";
import { ClearanceTable } from "./clearance";

export interface DesignIssues {
  /** Stones closer to a neighbour than the clearance allows. */
  tooClose: Set<number>;
  /** Stones that actually overlap a neighbour. */
  overlapping: Set<number>;
  /** Stones reaching outside the printable area. */
  outOfBounds: Set<number>;
}

export function buildIndex(stones: readonly Stone[], cellSize?: number): SpatialIndex<Stone> {
  let maxD = 1;
  for (const s of stones) if (s.d > maxD) maxD = s.d;
  const index = new SpatialIndex<Stone>(cellSize ?? maxD * 1.5);
  for (const s of stones) if (s.active) index.insert(s);
  return index;
}

/** Checks every active stone against the physical rules. Used after generation and after manual edits. */
export function validateDesign(
  stones: readonly Stone[],
  sizes: readonly StoneSizeDef[],
  area: Rect,
  settings: Pick<PlacementSettings, "clearance" | "allowOverlap">,
): DesignIssues {
  const issues: DesignIssues = { tooClose: new Set(), overlapping: new Set(), outOfBounds: new Set() };
  const clearance = new ClearanceTable(sizes, settings);
  const index = buildIndex(stones);
  const eps = 1e-6;
  for (const s of stones) {
    if (!s.active) continue;
    const r = s.d / 2;
    if (s.x - r < area.x - eps || s.y - r < area.y - eps || s.x + r > area.x + area.w + eps || s.y + r > area.y + area.h + eps) {
      issues.outOfBounds.add(s.id);
    }
    const reach = r + index.maxDiameter / 2 + clearance.maxGap;
    index.forEachInBox(s.x - reach, s.y - reach, s.x + reach, s.y + reach, (o) => {
      if (o.id <= s.id) return;
      const dist = Math.hypot(o.x - s.x, o.y - s.y);
      const touch = r + o.d / 2;
      if (dist < touch - eps) {
        issues.overlapping.add(s.id);
        issues.overlapping.add(o.id);
      }
      if (dist < touch + clearance.gap(s.sizeId, o.sizeId) - eps) {
        issues.tooClose.add(s.id);
        issues.tooClose.add(o.id);
      }
    });
  }
  return issues;
}

/** Can a stone be put here without breaking the clearance rule? `ignore` skips the stones being moved. */
export function canPlace(
  index: SpatialIndex<Stone>,
  clearance: ClearanceTable,
  x: number,
  y: number,
  d: number,
  sizeId: string,
  ignore?: (s: Stone) => boolean,
): boolean {
  return !index.collides(x, y, d, (o) => clearance.gap(sizeId, o.sizeId), clearance.maxGap, ignore);
}
