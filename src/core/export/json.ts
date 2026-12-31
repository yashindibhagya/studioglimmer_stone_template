import { stoneLabel, type CanvasConfig, type ImageAdjustments, type PlacementSettings, type Stone, type StoneColorDef, type StoneSizeDef } from "../types";

export const PROJECT_JSON_VERSION = 1;

export interface ProjectJson {
  format: "glimmer-studio-project";
  version: number;
  exported_at: string;
  project: { name: string; status?: string };
  canvas: CanvasConfig;
  image_adjustments?: ImageAdjustments;
  placement?: PlacementSettings;
  wastage_percent?: number;
  stone_sizes: Array<{ id: string; name: string; diameter_mm: number; clearance_mm: number }>;
  stone_colors: Array<{ id: string; name: string; hex: string; label: string | null }>;
  stones: Array<{
    stone_id: string;
    x_mm: number;
    y_mm: number;
    diameter_mm: number;
    size: string;
    size_id: string;
    color: string;
    color_name: string;
    color_id: string;
    rotation: number;
    status: "active" | "deleted";
  }>;
}

export interface ProjectJsonInput {
  projectName: string;
  status?: string;
  canvas: CanvasConfig;
  adjustments?: ImageAdjustments;
  placement?: PlacementSettings;
  wastagePercent?: number;
  sizes: StoneSizeDef[];
  colors: StoneColorDef[];
  /** All stones, including soft-deleted ones. */
  stones: Stone[];
}

export function buildProjectJson(input: ProjectJsonInput, now = new Date()): ProjectJson {
  const colorById = new Map(input.colors.map((c) => [c.id, c]));
  const sizeById = new Map(input.sizes.map((s) => [s.id, s]));
  return {
    format: "glimmer-studio-project",
    version: PROJECT_JSON_VERSION,
    exported_at: now.toISOString(),
    project: { name: input.projectName, status: input.status },
    canvas: input.canvas,
    image_adjustments: input.adjustments,
    placement: input.placement,
    wastage_percent: input.wastagePercent,
    stone_sizes: input.sizes.map((s) => ({ id: s.id, name: s.name, diameter_mm: s.diameterMm, clearance_mm: s.clearanceMm })),
    stone_colors: input.colors.map((c) => ({ id: c.id, name: c.name, hex: c.hex, label: c.label ?? null })),
    stones: input.stones.map((s) => ({
      stone_id: stoneLabel(s.id),
      x_mm: s.x,
      y_mm: s.y,
      diameter_mm: s.d,
      size: sizeById.get(s.sizeId)?.name ?? "",
      size_id: s.sizeId,
      color: colorById.get(s.colorId)?.hex ?? "",
      color_name: colorById.get(s.colorId)?.name ?? "",
      color_id: s.colorId,
      rotation: s.rotation,
      status: s.active ? "active" : "deleted",
    })),
  };
}

/** Reads a project file back into engine types. Throws a readable error for anything malformed. */
export function parseProjectJson(text: string): ProjectJsonInput {
  let data: ProjectJson;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  if (!data || data.format !== "glimmer-studio-project") throw new Error("This is not a Glimmer Studio project file.");
  if (data.version > PROJECT_JSON_VERSION) throw new Error("This project file was made by a newer version of Glimmer Studio.");
  if (!Array.isArray(data.stones) || !Array.isArray(data.stone_sizes) || !Array.isArray(data.stone_colors)) {
    throw new Error("The project file is missing its stone data.");
  }
  return {
    projectName: data.project?.name ?? "Imported design",
    status: data.project?.status,
    canvas: data.canvas,
    adjustments: data.image_adjustments,
    placement: data.placement,
    wastagePercent: data.wastage_percent,
    sizes: data.stone_sizes.map((s) => ({ id: s.id, name: s.name, diameterMm: s.diameter_mm, clearanceMm: s.clearance_mm })),
    colors: data.stone_colors.map((c) => ({ id: c.id, name: c.name, hex: c.hex, label: c.label })),
    stones: data.stones.map((s) => {
      const id = Number(String(s.stone_id).replace(/\D/g, ""));
      if (!Number.isFinite(id) || !Number.isFinite(s.x_mm) || !Number.isFinite(s.y_mm) || !(s.diameter_mm > 0)) {
        throw new Error(`Stone ${s.stone_id} has invalid measurements.`);
      }
      return { id, x: s.x_mm, y: s.y_mm, d: s.diameter_mm, sizeId: s.size_id, colorId: s.color_id, rotation: s.rotation ?? 0, active: s.status !== "deleted" };
    }),
  };
}
