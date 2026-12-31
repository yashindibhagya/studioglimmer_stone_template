"use client";
import type { Raster } from "@/core/types";

export const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];
export const ACCEPTED_EXTENSIONS = ".png,.jpg,.jpeg,.webp,.svg";

/**
 * Decodes an image (PNG, JPG, WebP or SVG) into RGBA pixels, scaled so its longer side is at
 * most `maxSide`. The file itself is never changed.
 */
export async function loadRaster(source: Blob | string, maxSide = 1600): Promise<Raster> {
  const url = typeof source === "string" ? source : URL.createObjectURL(source);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error("This image could not be opened. The file may be damaged or in an unsupported format.");
    }
    // SVGs without a fixed size report 0; give them a sensible default.
    const nw = img.naturalWidth || 1000, nh = img.naturalHeight || 1000;
    const isSvg = typeof source !== "string" && source.type === "image/svg+xml";
    const k = Math.min(isSvg ? Infinity : 1, maxSide / Math.max(nw, nh));
    const w = Math.max(1, Math.round(nw * k)), h = Math.max(1, Math.round(nh * k));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Your browser could not create a drawing surface.");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    return { width: w, height: h, data: data.data };
  } finally {
    if (typeof source !== "string") URL.revokeObjectURL(url);
  }
}

export function rasterToCanvas(raster: Raster, target?: HTMLCanvasElement): HTMLCanvasElement {
  const canvas = target ?? document.createElement("canvas");
  canvas.width = raster.width;
  canvas.height = raster.height;
  const data = new ImageData(new Uint8ClampedArray(raster.data), raster.width, raster.height);
  canvas.getContext("2d")!.putImageData(data, 0, 0);
  return canvas;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
