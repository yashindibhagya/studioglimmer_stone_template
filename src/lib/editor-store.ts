"use client";
import { create } from "zustand";
import type { Stone } from "@/core/types";

/** One stone's change. `before: null` means the stone was created; `after: null` only occurs when undoing that. */
export interface Change {
  before: Stone | null;
  after: Stone | null;
}

export type Tool = "select" | "move" | "add" | "delete" | "paint" | "resize" | "pan";

export interface LayerVisibility {
  stones: boolean;
  reference: boolean;
  outline: boolean;
  grid: boolean;
  rulers: boolean;
  issues: boolean;
}

interface EditorState {
  stones: Stone[];
  selection: ReadonlySet<number>;
  tool: Tool;
  brush: { sizeId: string; colorId: string };
  undoStack: Change[][];
  redoStack: Change[][];
  /** Bumped on every edit; compared with `savedVersion` to know if there is unsaved work. */
  version: number;
  savedVersion: number;
  layers: LayerVisibility;
  referenceOpacity: number;
  hiddenColors: ReadonlySet<string>;
  hiddenSizes: ReadonlySet<string>;
  /** Refuse edits that would break the clearance rule or leave the printable area. */
  enforceRules: boolean;

  load: (stones: Stone[], brush: { sizeId: string; colorId: string }) => void;
  commit: (changes: Change[], select?: number[]) => void;
  undo: () => void;
  redo: () => void;
  setSelection: (ids: Iterable<number>) => void;
  setTool: (tool: Tool) => void;
  setBrush: (patch: Partial<{ sizeId: string; colorId: string }>) => void;
  toggleLayer: (layer: keyof LayerVisibility) => void;
  setReferenceOpacity: (v: number) => void;
  toggleHidden: (kind: "color" | "size", id: string) => void;
  setEnforceRules: (v: boolean) => void;
  markSaved: (version: number) => void;
}

const UNDO_LIMIT = 200;

/** Applies changes forwards (`after`) or backwards (`before`) and returns the new stone list. */
export function applyChanges(stones: readonly Stone[], changes: readonly Change[], direction: "forward" | "backward"): Stone[] {
  const indexById = new Map<number, number>();
  stones.forEach((s, i) => indexById.set(s.id, i));
  const next = stones.slice();
  const removed = new Set<number>();
  for (const c of changes) {
    const from = direction === "forward" ? c.before : c.after;
    const to = direction === "forward" ? c.after : c.before;
    if (from && to) {
      const i = indexById.get(from.id);
      if (i !== undefined) next[i] = to;
    } else if (to) {
      indexById.set(to.id, next.length);
      next.push(to);
    } else if (from) {
      removed.add(from.id);
    }
  }
  return removed.size ? next.filter((s) => !removed.has(s.id)) : next;
}

export const useEditor = create<EditorState>((set, get) => ({
  stones: [],
  selection: new Set(),
  tool: "select",
  brush: { sizeId: "", colorId: "" },
  undoStack: [],
  redoStack: [],
  version: 0,
  savedVersion: 0,
  layers: { stones: true, reference: false, outline: false, grid: false, rulers: true, issues: true },
  referenceOpacity: 0.5,
  hiddenColors: new Set(),
  hiddenSizes: new Set(),
  enforceRules: true,

  load: (stones, brush) => set({ stones, brush, selection: new Set(), undoStack: [], redoStack: [], version: 0, savedVersion: 0, hiddenColors: new Set(), hiddenSizes: new Set(), tool: "select" }),

  commit: (changes, select) => {
    if (changes.length === 0) return;
    const s = get();
    set({
      stones: applyChanges(s.stones, changes, "forward"),
      undoStack: [...s.undoStack.slice(-(UNDO_LIMIT - 1)), changes],
      redoStack: [],
      version: s.version + 1,
      ...(select ? { selection: new Set(select) } : {}),
    });
  },

  // Undo and redo only touch memory. Nothing is written to the database until the user saves.
  undo: () => {
    const s = get();
    const changes = s.undoStack.at(-1);
    if (!changes) return;
    const stones = applyChanges(s.stones, changes, "backward");
    const alive = new Set(stones.filter((x) => x.active).map((x) => x.id));
    set({ stones, undoStack: s.undoStack.slice(0, -1), redoStack: [...s.redoStack, changes], version: s.version + 1, selection: new Set([...s.selection].filter((id) => alive.has(id))) });
  },
  redo: () => {
    const s = get();
    const changes = s.redoStack.at(-1);
    if (!changes) return;
    const stones = applyChanges(s.stones, changes, "forward");
    const alive = new Set(stones.filter((x) => x.active).map((x) => x.id));
    set({ stones, redoStack: s.redoStack.slice(0, -1), undoStack: [...s.undoStack, changes], version: s.version + 1, selection: new Set([...s.selection].filter((id) => alive.has(id))) });
  },

  setSelection: (ids) => set({ selection: new Set(ids) }),
  setTool: (tool) => set({ tool }),
  setBrush: (patch) => set((s) => ({ brush: { ...s.brush, ...patch } })),
  toggleLayer: (layer) => set((s) => ({ layers: { ...s.layers, [layer]: !s.layers[layer] } })),
  setReferenceOpacity: (referenceOpacity) => set({ referenceOpacity }),
  toggleHidden: (kind, id) =>
    set((s) => {
      const key = kind === "color" ? "hiddenColors" : "hiddenSizes";
      const next = new Set(s[key]);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      // Hidden stones cannot stay selected: editing something invisible is a trap.
      const hidden = (st: Stone) => (kind === "color" ? next.has(st.colorId) : next.has(st.sizeId));
      const drop = new Set(s.stones.filter((st) => s.selection.has(st.id) && hidden(st)).map((st) => st.id));
      return { [key]: next, selection: new Set([...s.selection].filter((x) => !drop.has(x))) } as Partial<EditorState>;
    }),
  setEnforceRules: (enforceRules) => set({ enforceRules }),
  markSaved: (version) => set({ savedVersion: version }),
}));
