import { DEFAULT_COSTS, type CostInputs } from "./cost";
import type { PageSizeName } from "./export/pdf";
import { DEFAULT_ADJUSTMENTS, DEFAULT_CANVAS, DEFAULT_PLACEMENT, type CanvasConfig, type ImageAdjustments, type PlacementSettings, type Stone, type Unit } from "./types";

export type ProjectStatus = "DRAFT" | "PROCESSING" | "COMPLETED" | "ARCHIVED";

/** Everything about a project that is not a stone: stored as one JSON document. */
export interface ProjectConfig {
  canvas: CanvasConfig;
  adjustments: ImageAdjustments;
  /** Width ÷ height of the prepared image, once one is uploaded. */
  imageAspect: number | null;
  sizeIds: string[];
  colorIds: string[];
  placement: PlacementSettings;
  wastagePercent: number;
  costs: CostInputs;
  /** Furthest wizard step reached (1–7). */
  wizardStep: number;
  generatedAt: string | null;
  /** Fingerprint of the settings the current stones were generated from. */
  generatedKey: string | null;
}

export function normalizeConfig(raw: unknown, defaults?: { wastagePercent?: number; unit?: Unit }): ProjectConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ProjectConfig>;
  return {
    canvas: { ...DEFAULT_CANVAS, ...(defaults?.unit ? { unit: defaults.unit } : {}), ...r.canvas },
    adjustments: { ...DEFAULT_ADJUSTMENTS, ...r.adjustments },
    imageAspect: typeof r.imageAspect === "number" ? r.imageAspect : null,
    sizeIds: Array.isArray(r.sizeIds) ? r.sizeIds : [],
    colorIds: Array.isArray(r.colorIds) ? r.colorIds : [],
    placement: { ...DEFAULT_PLACEMENT, ...r.placement },
    wastagePercent: typeof r.wastagePercent === "number" ? r.wastagePercent : (defaults?.wastagePercent ?? 10),
    costs: { ...DEFAULT_COSTS, ...r.costs },
    wizardStep: typeof r.wizardStep === "number" ? r.wizardStep : 1,
    generatedAt: typeof r.generatedAt === "string" ? r.generatedAt : null,
    generatedKey: typeof r.generatedKey === "string" ? r.generatedKey : null,
  };
}

export interface UserSettings {
  currency: string;
  wastagePercent: number;
  unit: Unit;
  pageSize: PageSizeName;
  /** What the 100 mm calibration square measured when printed. */
  calibration: { measuredWidthMm: number; measuredHeightMm: number };
}

export const DEFAULT_SETTINGS: UserSettings = {
  currency: "LKR",
  wastagePercent: 10,
  unit: "cm",
  pageSize: "A4",
  calibration: { measuredWidthMm: 100, measuredHeightMm: 100 },
};

export function normalizeSettings(raw: unknown): UserSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<UserSettings>;
  return { ...DEFAULT_SETTINGS, ...r, calibration: { ...DEFAULT_SETTINGS.calibration, ...r.calibration } };
}

/** Printer correction factors: expected ÷ measured. */
export function calibrationScale(s: UserSettings): { scaleX: number; scaleY: number } {
  const f = (measured: number) => (measured > 50 && measured < 200 ? 100 / measured : 1);
  return { scaleX: f(s.calibration.measuredWidthMm), scaleY: f(s.calibration.measuredHeightMm) };
}

/** Compact wire format for stones: one array per stone instead of one object. */
export interface StonePayload {
  sizeIds: string[];
  colorIds: string[];
  /** [id, x, y, d, sizeIndex, colorIndex, rotation, active] */
  rows: number[][];
}

export function packStones(stones: readonly Stone[]): StonePayload {
  const sizeIds: string[] = [], colorIds: string[] = [];
  const sizeIdx = new Map<string, number>(), colorIdx = new Map<string, number>();
  const idx = (map: Map<string, number>, list: string[], id: string) => {
    let i = map.get(id);
    if (i === undefined) { i = list.length; list.push(id); map.set(id, i); }
    return i;
  };
  const rows = stones.map((s) => [s.id, s.x, s.y, s.d, idx(sizeIdx, sizeIds, s.sizeId), idx(colorIdx, colorIds, s.colorId), s.rotation, s.active ? 1 : 0]);
  return { sizeIds, colorIds, rows };
}

export function unpackStones(p: StonePayload): Stone[] {
  return p.rows.map((r) => ({ id: r[0], x: r[1], y: r[2], d: r[3], sizeId: p.sizeIds[r[4]], colorId: p.colorIds[r[5]], rotation: r[6], active: r[7] === 1 }));
}

/** Starter library. Nominal diameters vary by supplier; users edit these to match their stock. */
export const STARTER_SIZES = [
  { name: "SS3", diameterMm: 1.4, clearanceMm: 0.15, isDefault: false },
  { name: "SS4", diameterMm: 1.6, clearanceMm: 0.15, isDefault: false },
  { name: "SS5", diameterMm: 1.8, clearanceMm: 0.2, isDefault: false },
  { name: "SS6", diameterMm: 2.0, clearanceMm: 0.2, isDefault: false },
  { name: "SS10", diameterMm: 2.8, clearanceMm: 0.2, isDefault: true },
  { name: "SS12", diameterMm: 3.1, clearanceMm: 0.2, isDefault: false },
  { name: "SS16", diameterMm: 4.0, clearanceMm: 0.3, isDefault: true },
  { name: "SS20", diameterMm: 4.7, clearanceMm: 0.3, isDefault: true },
  { name: "SS30", diameterMm: 6.4, clearanceMm: 0.4, isDefault: false },
];

export const STARTER_COLORS = [
  { name: "Jet Black", hex: "#0a0a0a" },
  { name: "Crystal Clear", hex: "#f2f5f7" },
  { name: "Crystal AB", hex: "#d9c7f0" },
  { name: "Silver", hex: "#a9adb3" },
  { name: "Light Pink", hex: "#f7b6cf" },
  { name: "Dark Pink", hex: "#d6307f" },
  { name: "Red", hex: "#c8102e" },
  { name: "Blue", hex: "#1f4fbf" },
  { name: "Gold", hex: "#d4a437" },
];

/**
 * Fingerprint of everything that decides where stones go. When it differs from the one stored
 * at generation time, the design is out of date and must be recalculated.
 */
export function generationKey(config: ProjectConfig, sizes: ReadonlyArray<{ id: string; diameterMm: number; clearanceMm: number }>, colors: ReadonlyArray<{ id: string; hex: string }>): string {
  const { canvasColor: _c, unit: _u, ...canvas } = config.canvas;
  void _c; void _u;
  const text = JSON.stringify([
    canvas, config.adjustments, config.imageAspect, config.placement,
    sizes.filter((s) => config.sizeIds.includes(s.id)).map((s) => [s.id, s.diameterMm, s.clearanceMm]).sort(),
    colors.filter((c) => config.colorIds.includes(c.id)).map((c) => [c.id, c.hex]).sort(),
  ]);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `${text.length}:${h >>> 0}`;
}

/** Width ÷ height of the image after rotation and cropping. */
export function adjustedAspect(sourceWidth: number, sourceHeight: number, adj: Pick<ImageAdjustments, "rotation" | "crop">): number {
  let a = adj.rotation === 90 || adj.rotation === 270 ? sourceHeight / sourceWidth : sourceWidth / sourceHeight;
  if (adj.crop) a *= adj.crop.w / adj.crop.h;
  return a;
}
