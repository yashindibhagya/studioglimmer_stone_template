import type { CanvasConfig, Stone, StoneColorDef, StoneSizeDef } from "../types";

/** Everything an exporter needs. Built once from the live design so every format agrees. */
export interface ExportDesign {
  projectName: string;
  canvas: CanvasConfig;
  sizes: StoneSizeDef[];
  colors: StoneColorDef[];
  /** Active stones only. */
  stones: Stone[];
}

export type LayerFilter = { kind: "all" } | { kind: "color"; id: string } | { kind: "size"; id: string };

export function filterStones(stones: readonly Stone[], layer: LayerFilter): Stone[] {
  return stones.filter((s) => s.active && (layer.kind === "all" || (layer.kind === "color" ? s.colorId === layer.id : s.sizeId === layer.id)));
}

export function layerSuffix(design: ExportDesign, layer: LayerFilter): string {
  if (layer.kind === "all") return "";
  const name = layer.kind === "color" ? design.colors.find((c) => c.id === layer.id)?.name : design.sizes.find((s) => s.id === layer.id)?.name;
  return `-${slug(name ?? layer.kind)}`;
}

export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "design";
}

/** Trims float noise: 12.300000001 → "12.3". */
export function num(v: number, digits = 3): string {
  return String(Number(v.toFixed(digits)));
}
