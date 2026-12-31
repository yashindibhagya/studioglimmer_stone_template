import { hexToRgb, luminance } from "@/core/color";
import type { Stone } from "@/core/types";

const darkCache = new Map<string, boolean>();
function isDark(hex: string): boolean {
  let v = darkCache.get(hex);
  if (v === undefined) {
    const { r, g, b } = hexToRgb(hex);
    v = luminance(r, g, b) < 70;
    darkCache.set(hex, v);
  }
  return v;
}

/**
 * Draws stones onto a context whose transform already maps millimetres to pixels.
 * Stones are batched per colour into a single path, which keeps tens of thousands of
 * circles fast. `scale` is pixels per millimetre, used only to pick the level of detail.
 */
export function drawStones(
  ctx: CanvasRenderingContext2D,
  stones: readonly Stone[],
  hexOf: (colorId: string) => string,
  scale: number,
  offset?: { dx: number; dy: number },
): void {
  const groups = new Map<string, Stone[]>();
  for (const s of stones) {
    const g = groups.get(s.colorId);
    if (g) g.push(s);
    else groups.set(s.colorId, [s]);
  }
  const dx = offset?.dx ?? 0, dy = offset?.dy ?? 0;
  const TAU = Math.PI * 2;
  for (const [colorId, list] of groups) {
    const hex = hexOf(colorId);
    ctx.fillStyle = hex;
    ctx.beginPath();
    let detailed = false;
    for (const s of list) {
      const r = s.d / 2;
      if (s.d * scale < 1.6) {
        ctx.rect(s.x + dx - r, s.y + dy - r, s.d, s.d);
      } else {
        ctx.moveTo(s.x + dx + r, s.y + dy);
        ctx.arc(s.x + dx, s.y + dy, r, 0, TAU);
        if (s.d * scale >= 5) detailed = true;
      }
    }
    ctx.fill();
    if (!detailed) continue;
    // A rim so pale stones read on a pale backing and dark stones on a dark one.
    ctx.lineWidth = 0.7 / scale;
    ctx.strokeStyle = isDark(hex) ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.28)";
    ctx.stroke();
    // A small highlight, so stones look faceted rather than flat.
    ctx.fillStyle = isDark(hex) ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.4)";
    ctx.beginPath();
    for (const s of list) {
      if (s.d * scale < 5) continue;
      const r = s.d / 2;
      ctx.moveTo(s.x + dx - r * 0.25 + r * 0.3, s.y + dy - r * 0.3);
      ctx.arc(s.x + dx - r * 0.25, s.y + dy - r * 0.3, r * 0.3, 0, TAU);
    }
    ctx.fill();
  }
}

/** Renders a whole design to a new canvas, `pxPerMm` pixels per millimetre. */
export function renderDesign(
  stones: readonly Stone[],
  hexOf: (colorId: string) => string,
  canvas: { widthMm: number; heightMm: number; canvasColor: string },
  pxPerMm: number,
  background: string | null = canvas.canvasColor,
): HTMLCanvasElement {
  const el = document.createElement("canvas");
  el.width = Math.max(1, Math.round(canvas.widthMm * pxPerMm));
  el.height = Math.max(1, Math.round(canvas.heightMm * pxPerMm));
  const ctx = el.getContext("2d");
  if (!ctx) throw new Error("Your browser could not create a drawing surface.");
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, el.width, el.height);
  }
  ctx.setTransform(pxPerMm, 0, 0, pxPerMm, 0, 0);
  drawStones(ctx, stones.filter((s) => s.active), hexOf, pxPerMm);
  return el;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = "image/png", quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The image could not be created. It may be too large for this browser."))), type, quality),
  );
}
