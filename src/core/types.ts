/**
 * Shared domain types. Every length is in millimetres unless the name says otherwise;
 * coordinates are measured from the top-left corner of the physical canvas.
 */

export type Unit = "mm" | "cm" | "in";

export interface StoneSizeDef {
  id: string;
  name: string;
  /** Nominal stone diameter. Configurable per supplier, never assumed. */
  diameterMm: number;
  /** Default edge-to-edge gap this size wants around it. */
  clearanceMm: number;
}

export interface StoneColorDef {
  id: string;
  name: string;
  hex: string;
  label?: string | null;
}

/** One physical rhinestone. `id` is the per-project sequence number (ST-00001). */
export interface Stone {
  id: number;
  x: number;
  y: number;
  d: number;
  sizeId: string;
  colorId: string;
  rotation: number;
  active: boolean;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type FitMode = "contain" | "cover" | "stretch";

export interface CanvasConfig {
  widthMm: number;
  heightMm: number;
  /** Unit the user works in; storage is always millimetres. */
  unit: Unit;
  marginMm: number;
  fit: FitMode;
  /** 0.1–1: how much of the printable area the image may use. */
  imageScale: number;
  /** Colour of the physical backing, used for previews only. */
  canvasColor: string;
}

export interface ImageAdjustments {
  /** Crop in fractions of the (rotated) source image. */
  crop: Rect | null;
  rotation: 0 | 90 | 180 | 270;
  brightness: number; // -100..100
  contrast: number; // -100..100
  grayscale: boolean;
  invert: boolean;
  edgeDetect: boolean;
  /** 0..255, or null when thresholding is off. */
  threshold: number | null;
  removeBackground: boolean;
  backgroundTolerance: number; // 0..100
}

export type PlacementMode = "grid" | "honeycomb" | "outline" | "detail" | "mixed" | "portrait" | "manual";
export type SizeMode = "auto" | "manual" | "hybrid";

export type ClearanceRule = { mode: "library" } | { mode: "fixed"; mm: number };

/** How one stone size may be used by the mixed-size engine. */
export interface SizeRule {
  sizeId: string;
  enabled: boolean;
  /** Minimum distance from the stone centre to the nearest image edge. 0 = may go anywhere. */
  minSpaceMm: number;
  /** Whether this size may be used to trace outlines. */
  useForEdges: boolean;
}

export interface PlacementSettings {
  mode: PlacementMode;
  sizeMode: SizeMode;
  /** Size for single-size modes and for the fill of detail mode. */
  primarySizeId: string | null;
  /** Size used along outlines in outline and detail modes. */
  outlineSizeId: string | null;
  /** 0.3–1. 1 packs stones as tightly as the clearance allows. */
  density: number;
  clearance: ClearanceRule;
  allowOverlap: boolean;
  maxColors: number;
  /** Fraction of a stone's footprint that must lie on the artwork. */
  coverageThreshold: number;
  /** 0–1. 0 uses colour-region borders only; higher also follows fainter image edges. */
  detailSensitivity: number;
  /** 0–1. Higher gives smoother outlines. */
  edgeSmoothing: number;
  removeIsolated: boolean;
  /** Follow thin strokes (lettering, line art) with a single row of stones along their centre. */
  followLines: boolean;
  /** Trace outlines before filling (mixed mode). */
  outlineFirst: boolean;
  /** Palette colours that should be left empty (e.g. the backing colour). */
  skipColorIds: string[];
  /** Manual / hybrid rules. Ignored in automatic mode. */
  sizeRules: SizeRule[];
  /** Portrait mode: place stones on the dark parts instead of the light ones (for a light backing). */
  portraitInvert: boolean;
  /** Portrait mode, 0–1. 0.5 is neutral; higher puts more stones in the midtones. */
  portraitBalance: number;
  /** Portrait mode, 0–0.5. Tones darker than this get no stones at all. */
  portraitShadows: number;
}

export interface Raster {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel. */
  data: Uint8ClampedArray;
}

export const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  crop: null,
  rotation: 0,
  brightness: 0,
  contrast: 0,
  grayscale: false,
  invert: false,
  edgeDetect: false,
  threshold: null,
  removeBackground: false,
  backgroundTolerance: 20,
};

export const DEFAULT_CANVAS: CanvasConfig = {
  widthMm: 300,
  heightMm: 400,
  unit: "cm",
  marginMm: 5,
  fit: "contain",
  imageScale: 1,
  canvasColor: "#111111",
};

export const DEFAULT_PLACEMENT: PlacementSettings = {
  mode: "mixed",
  sizeMode: "hybrid",
  primarySizeId: null,
  outlineSizeId: null,
  density: 1,
  clearance: { mode: "library" },
  allowOverlap: false,
  maxColors: 8,
  coverageThreshold: 0.5,
  detailSensitivity: 0.4,
  edgeSmoothing: 0.5,
  removeIsolated: true,
  followLines: true,
  outlineFirst: true,
  skipColorIds: [],
  sizeRules: [],
  portraitInvert: false,
  portraitBalance: 0.5,
  portraitShadows: 0.06,
};

export function stoneLabel(id: number): string {
  return `ST-${String(id).padStart(5, "0")}`;
}
