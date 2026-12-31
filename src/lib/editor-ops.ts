"use client";
import type { Stone, StoneSizeDef } from "@/core/types";
import { addStone, deleteStones, duplicateStones, moveStones, recolorStones, resizeStones, type EditResult, type Rules } from "./editor-actions";
import { useEditor } from "./editor-store";
import { toast } from "./toast";

/** Editing commands bound to the store. Every command is one undo step. */
export function createOps(getRules: () => Rules, getSize: (id: string) => StoneSizeDef | undefined) {
  const state = () => useEditor.getState();
  const selected = (): Stone[] => {
    const { stones, selection } = state();
    return selection.size ? stones.filter((s) => s.active && selection.has(s.id)) : [];
  };
  const nextId = () => state().stones.reduce((m, s) => Math.max(m, s.id), 0) + 1;
  const apply = (result: EditResult, select?: number[]): boolean => {
    if (!result.ok) {
      toast.error(result.reason);
      return false;
    }
    state().commit(result.changes, select);
    if (result.skipped) toast.info(`${result.skipped} stone${result.skipped === 1 ? " was" : "s were"} left unchanged because there is not enough room.`);
    return true;
  };

  return {
    selected,
    deleteSelection() {
      const changes = deleteStones(selected());
      state().commit(changes, []);
    },
    deleteOne(stone: Stone) {
      const sel = state().selection;
      state().commit(deleteStones(sel.has(stone.id) ? selected() : [stone]), []);
    },
    duplicateSelection() {
      const result = duplicateStones(selected(), nextId(), getRules());
      apply(result, result.ok ? result.ids : undefined);
    },
    nudge(dx: number, dy: number) {
      apply(moveStones(selected(), dx, dy, getRules()));
    },
    moveSelection(dx: number, dy: number): boolean {
      return apply(moveStones(selected(), dx, dy, getRules()));
    },
    /** Moves one stone to an exact position (used by the X / Y fields). */
    moveTo(stone: Stone, x: number, y: number) {
      apply(moveStones([stone], x - stone.x, y - stone.y, getRules()));
    },
    recolor(stones: Stone[], colorId: string) {
      state().commit(recolorStones(stones, colorId));
    },
    resize(stones: Stone[], sizeId: string) {
      const size = getSize(sizeId);
      if (!size) return toast.error("That stone size is no longer in the library.");
      apply(resizeStones(stones, size, getRules()));
    },
    addAt(x: number, y: number) {
      const { brush } = state();
      const size = getSize(brush.sizeId);
      if (!size || !brush.colorId) return toast.error("Choose a stone size and colour for new stones first.");
      const id = nextId();
      apply(addStone(id, x, y, size, brush.colorId, getRules()), [id]);
    },
    selectAll() {
      const { stones, hiddenColors, hiddenSizes } = state();
      state().setSelection(stones.filter((s) => s.active && !hiddenColors.has(s.colorId) && !hiddenSizes.has(s.sizeId)).map((s) => s.id));
    },
  };
}

export type EditorOps = ReturnType<typeof createOps>;
