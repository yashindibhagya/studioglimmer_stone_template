import { beforeEach, describe, expect, it } from "vitest";
import { ClearanceTable } from "@/core/placement/clearance";
import { buildIndex, validateDesign } from "@/core/placement/validate";
import { computeStats } from "@/core/stats";
import type { Stone } from "@/core/types";
import { addStone, deleteStones, duplicateStones, findConflicts, moveStones, recolorStones, resizeStones, type Rules } from "@/lib/editor-actions";
import { applyChanges, useEditor } from "@/lib/editor-store";
import { COLORS, settings, SIZES } from "./helpers";

const small = SIZES[0], large = SIZES[SIZES.length - 1];
const area = { x: 0, y: 0, w: 100, h: 100 };
const placement = settings();
const stone = (id: number, x: number, y: number, size = small, colorId = COLORS[0].id): Stone => ({ id, x, y, d: size.diameterMm, sizeId: size.id, colorId, rotation: 0, active: true });
const rulesFor = (stones: Stone[], enforce = true): Rules => ({ enforce, area, clearance: new ClearanceTable(SIZES, placement), index: buildIndex(stones) });
const apply = (stones: Stone[], result: ReturnType<typeof moveStones>) => {
  if (!result.ok) throw new Error(result.reason);
  return applyChanges(stones, result.changes, "forward");
};
const clean = (stones: Stone[]) => {
  const v = validateDesign(stones, SIZES, area, placement);
  return v.tooClose.size + v.outOfBounds.size === 0;
};

describe("editor actions", () => {
  const base = [stone(1, 20, 20), stone(2, 40, 20), stone(3, 60, 20)];

  it("moves a stone to free space and keeps the design valid", () => {
    const next = apply(base, moveStones([base[0]], 5, 30, rulesFor(base)));
    expect(next.find((s) => s.id === 1)).toMatchObject({ x: 25, y: 50 });
    expect(clean(next)).toBe(true);
  });

  it("refuses a move onto another stone, and one that leaves the printable area", () => {
    expect(moveStones([base[0]], 20, 0, rulesFor(base)).ok).toBe(false);
    expect(moveStones([base[0]], 19.9 - small.diameterMm, 0, rulesFor(base)).ok).toBe(false); // touching: no clearance left
    expect(moveStones([base[0]], -30, 0, rulesFor(base)).ok).toBe(false);
  });

  it("moves a group together without the members blocking each other", () => {
    const next = apply(base, moveStones(base, 1, 1, rulesFor(base)));
    expect(next.map((s) => s.x)).toEqual([21, 41, 61]);
  });

  it("allows a rule-breaking move only when enforcement is off, and validation then reports it", () => {
    const next = apply(base, moveStones([base[0]], 20, 0, rulesFor(base, false)));
    expect(validateDesign(next, SIZES, area, placement).tooClose.size).toBe(2);
  });

  it("adds a stone only where it fits", () => {
    expect(addStone(9, 40.5, 20, small, COLORS[1].id, rulesFor(base)).ok).toBe(false);
    expect(addStone(9, 200, 20, small, COLORS[1].id, rulesFor(base)).ok).toBe(false);
    const next = apply(base, addStone(9, 50, 60, small, COLORS[1].id, rulesFor(base)));
    expect(next).toHaveLength(4);
    expect(next[3]).toMatchObject({ id: 9, x: 50, y: 60, d: small.diameterMm, active: true });
  });

  it("deletes softly, so counts drop but the record remains for undo", () => {
    const next = applyChanges(base, deleteStones([base[1]]), "forward");
    expect(next).toHaveLength(3);
    expect(next.filter((s) => s.active)).toHaveLength(2);
    expect(computeStats(next, SIZES, COLORS, 10).total).toBe(2);
  });

  it("recolours and updates the colour totals", () => {
    const next = applyChanges(base, recolorStones(base.slice(0, 2), COLORS[2].id), "forward");
    const stats = computeStats(next, SIZES, COLORS, 10);
    expect(stats.byColor.find((c) => c.id === COLORS[2].id)?.count).toBe(2);
    expect(stats.byColor.find((c) => c.id === COLORS[0].id)?.count).toBe(1);
  });

  it("resizes where the larger stone fits and skips where it does not", () => {
    const tight = [stone(1, 20, 20), stone(2, 20 + small.diameterMm + 0.5, 20), stone(3, 70, 70)];
    const result = resizeStones(tight, large, rulesFor(tight));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = applyChanges(tight, result.changes, "forward");
    expect(next.find((s) => s.id === 3)).toMatchObject({ d: large.diameterMm, sizeId: large.id });
    expect(result.skipped).toBeGreaterThan(0);
    expect(clean(next)).toBe(true);
  });

  it("duplicates into free space with new ids", () => {
    const result = duplicateStones([base[0]], 10, rulesFor(base));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = applyChanges(base, result.changes, "forward");
    expect(next).toHaveLength(4);
    expect(result.ids).toEqual([10]);
    expect(clean(next)).toBe(true);
  });

  it("flags conflicts between the proposed stones themselves", () => {
    const bad = findConflicts([stone(7, 50, 50), stone(8, 50.5, 50)], rulesFor([]));
    expect(bad.size).toBe(1);
  });
});

describe("editor history", () => {
  beforeEach(() => useEditor.getState().load([stone(1, 20, 20), stone(2, 40, 20)], { sizeId: small.id, colorId: COLORS[0].id }));
  const st = () => useEditor.getState();

  it("undoes and redoes each kind of edit exactly", () => {
    const original = st().stones;
    st().commit(deleteStones([original[0]]));
    const moved = moveStones([st().stones[1]], 3, 4, rulesFor(st().stones));
    if (moved.ok) st().commit(moved.changes);
    const added = addStone(3, 70, 70, small, COLORS[1].id, rulesFor(st().stones));
    if (added.ok) st().commit(added.changes);
    const edited = st().stones;
    expect(edited.filter((s) => s.active).map((s) => s.id)).toEqual([2, 3]);

    st().undo(); st().undo(); st().undo();
    expect(st().stones).toEqual(original);
    expect(st().undoStack).toHaveLength(0);
    st().redo(); st().redo(); st().redo();
    expect(st().stones).toEqual(edited);
  });

  it("clears redo after a new edit and tracks unsaved changes", () => {
    st().commit(deleteStones([st().stones[0]]));
    st().undo();
    expect(st().redoStack).toHaveLength(1);
    st().commit(recolorStones([st().stones[1]], COLORS[1].id));
    expect(st().redoStack).toHaveLength(0);
    expect(st().version).not.toBe(st().savedVersion);
    st().markSaved(st().version);
    expect(st().version).toBe(st().savedVersion);
  });

  it("removes an added stone completely when its creation is undone", () => {
    const added = addStone(3, 70, 70, small, COLORS[1].id, rulesFor(st().stones));
    if (added.ok) st().commit(added.changes, [3]);
    expect(st().selection.has(3)).toBe(true);
    st().undo();
    expect(st().stones.some((s) => s.id === 3)).toBe(false);
    expect(st().selection.size).toBe(0);
  });
});
