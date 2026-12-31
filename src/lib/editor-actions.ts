/**
 * Pure editing operations. Each returns the list of changes to commit, or a reason it cannot
 * be done. Nothing here touches React or the DOM, which keeps the rules testable.
 */
import { ClearanceTable } from "@/core/placement/clearance";
import { SpatialIndex } from "@/core/spatial";
import type { Rect, Stone, StoneSizeDef } from "@/core/types";
import { roundMm } from "@/core/units";
import type { Change } from "./editor-store";

export interface Rules {
  enforce: boolean;
  area: Rect;
  clearance: ClearanceTable;
  /** Index of every active stone. */
  index: SpatialIndex<Stone>;
}

export type EditResult = { ok: true; changes: Change[]; skipped?: number } | { ok: false; reason: string };

const EPS = 1e-6;

export function inBounds(s: Pick<Stone, "x" | "y" | "d">, area: Rect): boolean {
  const r = s.d / 2;
  return s.x - r >= area.x - EPS && s.y - r >= area.y - EPS && s.x + r <= area.x + area.w + EPS && s.y + r <= area.y + area.h + EPS;
}

/** Which of the proposed stones break a rule, checked against the rest of the design and each other. */
export function findConflicts(proposed: readonly Stone[], rules: Rules): Set<number> {
  const bad = new Set<number>();
  const ids = new Set(proposed.map((s) => s.id));
  const own = new SpatialIndex<Stone>(rules.index.cellSize);
  for (const s of proposed) {
    if (!inBounds(s, rules.area)) bad.add(s.id);
    else if (rules.index.collides(s.x, s.y, s.d, (o) => rules.clearance.gap(s.sizeId, o.sizeId), rules.clearance.maxGap, (o) => ids.has(o.id))) bad.add(s.id);
    else if (own.collides(s.x, s.y, s.d, (o) => rules.clearance.gap(s.sizeId, o.sizeId), rules.clearance.maxGap)) bad.add(s.id);
    own.insert(s);
  }
  return bad;
}

function describe(proposed: readonly Stone[], bad: Set<number>, area: Rect): string {
  const outside = proposed.filter((s) => bad.has(s.id) && !inBounds(s, area)).length;
  if (outside === bad.size) return outside === 1 ? "That would put the stone outside the printable area." : `${outside} stones would end up outside the printable area.`;
  return bad.size === 1 ? "That would put the stone too close to another stone." : `${bad.size} stones would end up too close to other stones.`;
}

export function moveStones(selected: readonly Stone[], dx: number, dy: number, rules: Rules): EditResult {
  if (selected.length === 0 || (dx === 0 && dy === 0)) return { ok: true, changes: [] };
  const moved = selected.map((s) => ({ ...s, x: roundMm(s.x + dx), y: roundMm(s.y + dy) }));
  if (rules.enforce) {
    const bad = findConflicts(moved, rules);
    if (bad.size) return { ok: false, reason: describe(moved, bad, rules.area) };
  }
  return { ok: true, changes: selected.map((before, i) => ({ before, after: moved[i] })) };
}

export function addStone(id: number, x: number, y: number, size: StoneSizeDef, colorId: string, rules: Rules): EditResult {
  const stone: Stone = { id, x: roundMm(x), y: roundMm(y), d: size.diameterMm, sizeId: size.id, colorId, rotation: 0, active: true };
  if (rules.enforce) {
    const bad = findConflicts([stone], rules);
    if (bad.size) return { ok: false, reason: describe([stone], bad, rules.area) };
  }
  return { ok: true, changes: [{ before: null, after: stone }] };
}

export function deleteStones(selected: readonly Stone[]): Change[] {
  return selected.filter((s) => s.active).map((before) => ({ before, after: { ...before, active: false } }));
}

export function recolorStones(selected: readonly Stone[], colorId: string): Change[] {
  return selected.filter((s) => s.colorId !== colorId).map((before) => ({ before, after: { ...before, colorId } }));
}

/**
 * Changes stone size. Stones that would no longer fit are left as they are and counted in
 * `skipped`. Each stone is checked against the design as it will be: neighbours already
 * enlarged at their new size, and neighbours that were skipped at their old size.
 */
export function resizeStones(selected: readonly Stone[], size: StoneSizeDef, rules: Rules): EditResult {
  const targets = selected.filter((s) => s.sizeId !== size.id || s.d !== size.diameterMm);
  if (targets.length === 0) return { ok: true, changes: [] };
  const check = rules.enforce && targets.some((s) => size.diameterMm > s.d);
  const ids = new Set(targets.map((s) => s.id));
  const pending = new SpatialIndex<Stone>(rules.index.cellSize);
  if (check) for (const s of targets) pending.insert(s);
  const changes: Change[] = [];
  let skipped = 0;
  for (const before of targets) {
    const after: Stone = { ...before, sizeId: size.id, d: size.diameterMm };
    if (check && after.d > before.d) {
      const gap = (o: Stone) => rules.clearance.gap(after.sizeId, o.sizeId);
      const blocked =
        !inBounds(after, rules.area) ||
        rules.index.collides(after.x, after.y, after.d, gap, rules.clearance.maxGap, (o) => ids.has(o.id)) ||
        pending.collides(after.x, after.y, after.d, gap, rules.clearance.maxGap, (o) => o.id === before.id);
      if (blocked) {
        skipped++;
        continue;
      }
    }
    if (check) {
      pending.remove(before);
      pending.insert(after);
    }
    changes.push({ before, after });
  }
  if (changes.length === 0) return { ok: false, reason: targets.length === 1 ? `There is not enough room for ${size.name} here.` : `None of the ${targets.length} stones has room to become ${size.name}.` };
  return { ok: true, changes, skipped };
}

/** Copies stones at an offset, nudging further out until the copies fit. */
export function duplicateStones(selected: readonly Stone[], nextId: number, rules: Rules): EditResult & { ids?: number[] } {
  if (selected.length === 0) return { ok: true, changes: [] };
  const maxD = Math.max(...selected.map((s) => s.d));
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const s of selected) { minX = Math.min(minX, s.x - s.d / 2); maxX = Math.max(maxX, s.x + s.d / 2); minY = Math.min(minY, s.y - s.d / 2); maxY = Math.max(maxY, s.y + s.d / 2); }
  const stepX = maxX - minX + rules.clearance.maxGap + 0.01, stepY = maxY - minY + rules.clearance.maxGap + 0.01;
  const offsets: Array<[number, number]> = [[stepX, 0], [0, stepY], [-stepX, 0], [0, -stepY], [stepX, stepY], [-stepX, stepY], [stepX, -stepY], [-stepX, -stepY], [maxD, maxD]];
  for (const [dx, dy] of offsets) {
    const copies = selected.map((s, i) => ({ ...s, id: nextId + i, x: roundMm(s.x + dx), y: roundMm(s.y + dy), active: true }));
    if (!rules.enforce || findConflicts(copies, rules).size === 0) {
      return { ok: true, changes: copies.map((after) => ({ before: null, after })), ids: copies.map((c) => c.id) };
    }
  }
  return { ok: false, reason: "There is no free space next to the selection for a copy. Move it to open space first, or switch off spacing rules." };
}
