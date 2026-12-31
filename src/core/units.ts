import type { CanvasConfig, FitMode, Rect, Unit } from "./types";

export const MM_PER_UNIT: Record<Unit, number> = { mm: 1, cm: 10, in: 25.4 };
/** PDF points per millimetre. */
export const PT_PER_MM = 72 / 25.4;

export function toMm(value: number, unit: Unit): number {
  return value * MM_PER_UNIT[unit];
}

export function fromMm(mm: number, unit: Unit): number {
  return mm / MM_PER_UNIT[unit];
}

export function formatLength(mm: number, unit: Unit): string {
  const v = fromMm(mm, unit);
  const digits = unit === "mm" ? 1 : 2;
  return `${Number(v.toFixed(digits))} ${unit}`;
}

/** Rounds to a micrometre so stored coordinates are stable and exact to compare. */
export function roundMm(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export const MAX_CANVAS_MM = 3000;
export const MIN_CANVAS_MM = 10;

export function validateCanvas(c: Pick<CanvasConfig, "widthMm" | "heightMm" | "marginMm">): string[] {
  const errors: string[] = [];
  for (const [name, v] of [["Width", c.widthMm], ["Height", c.heightMm]] as const) {
    if (!Number.isFinite(v)) errors.push(`${name} must be a number.`);
    else if (v < MIN_CANVAS_MM) errors.push(`${name} must be at least ${MIN_CANVAS_MM} mm.`);
    else if (v > MAX_CANVAS_MM) errors.push(`${name} must be at most ${MAX_CANVAS_MM} mm.`);
  }
  if (!Number.isFinite(c.marginMm) || c.marginMm < 0) errors.push("Margin cannot be negative.");
  else if (c.marginMm * 2 >= Math.min(c.widthMm, c.heightMm)) errors.push("Margin leaves no printable area.");
  return errors;
}

/** The area stones may occupy: the canvas minus its margin. */
export function printableArea(c: Pick<CanvasConfig, "widthMm" | "heightMm" | "marginMm">): Rect {
  return { x: c.marginMm, y: c.marginMm, w: c.widthMm - 2 * c.marginMm, h: c.heightMm - 2 * c.marginMm };
}

/**
 * Where the image sits on the canvas, in millimetres.
 * `contain` and `cover` keep the image's aspect ratio; `stretch` fills the printable area.
 */
export function fitImageRect(
  imageAspect: number,
  canvas: Pick<CanvasConfig, "widthMm" | "heightMm" | "marginMm">,
  fit: FitMode,
  scale = 1,
): Rect {
  const area = printableArea(canvas);
  let w = area.w;
  let h = area.h;
  if (fit !== "stretch") {
    const areaAspect = area.w / area.h;
    const widthLimited = fit === "contain" ? imageAspect >= areaAspect : imageAspect < areaAspect;
    if (widthLimited) h = area.w / imageAspect;
    else w = area.h * imageAspect;
  }
  w *= scale;
  h *= scale;
  return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
}

/** Maps between raster pixels and canvas millimetres. One pixel is never assumed to be one millimetre. */
export class PixelMapper {
  readonly pxPerMmX: number;
  readonly pxPerMmY: number;
  constructor(
    readonly rasterWidth: number,
    readonly rasterHeight: number,
    readonly imageRect: Rect,
  ) {
    this.pxPerMmX = rasterWidth / imageRect.w;
    this.pxPerMmY = rasterHeight / imageRect.h;
  }
  /** Average resolution, used for radii. */
  get pxPerMm(): number {
    return (this.pxPerMmX + this.pxPerMmY) / 2;
  }
  mmToPxX(xMm: number): number {
    return (xMm - this.imageRect.x) * this.pxPerMmX;
  }
  mmToPxY(yMm: number): number {
    return (yMm - this.imageRect.y) * this.pxPerMmY;
  }
  pxToMmX(px: number): number {
    return this.imageRect.x + px / this.pxPerMmX;
  }
  pxToMmY(py: number): number {
    return this.imageRect.y + py / this.pxPerMmY;
  }
}

/**
 * Raster size to analyse an image at: fine enough that the smallest stone spans
 * several pixels, capped so large canvases stay fast.
 */
export function analysisSize(imageRect: Rect, smallestDiameterMm: number, maxPixels = 2_400_000): { width: number; height: number } {
  let pxPerMm = Math.min(12, Math.max(2.5, 10 / Math.max(0.5, smallestDiameterMm)));
  const pixels = imageRect.w * imageRect.h * pxPerMm * pxPerMm;
  if (pixels > maxPixels) pxPerMm *= Math.sqrt(maxPixels / pixels);
  return {
    width: Math.max(8, Math.round(imageRect.w * pxPerMm)),
    height: Math.max(8, Math.round(imageRect.h * pxPerMm)),
  };
}
