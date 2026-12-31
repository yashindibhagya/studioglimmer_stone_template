import { stoneLabel } from "../types";
import { num, type ExportDesign } from "./model";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export interface SvgOptions {
  /** Draw the backing colour behind the stones. */
  background?: boolean;
  /** Thin outline so pale stones stay visible on a pale page. */
  stroke?: boolean;
}

/**
 * Editable SVG in real millimetres: the root is `width="…mm" height="…mm"` with a matching
 * viewBox, so one user unit is one millimetre and nothing is scaled or distorted.
 */
export function buildSvg(design: ExportDesign, opts: SvgOptions = {}): string {
  const { canvas, stones } = design;
  const colorById = new Map(design.colors.map((c) => [c.id, c]));
  const sizeById = new Map(design.sizes.map((s) => [s.id, s]));
  const groups = new Map<string, string[]>();
  for (const s of stones) {
    if (!s.active) continue;
    const size = sizeById.get(s.sizeId);
    const line = `    <circle id="${stoneLabel(s.id)}" cx="${num(s.x)}" cy="${num(s.y)}" r="${num(s.d / 2, 4)}" data-size="${esc(size?.name ?? "")}"/>`;
    const g = groups.get(s.colorId);
    if (g) g.push(line);
    else groups.set(s.colorId, [line]);
  }
  const out: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(canvas.widthMm)}mm" height="${num(canvas.heightMm)}mm" viewBox="0 0 ${num(canvas.widthMm)} ${num(canvas.heightMm)}">`,
    `  <title>${esc(design.projectName)}</title>`,
    `  <desc>Glimmer Studio rhinestone template. Units: millimetres. Stones: ${stones.filter((s) => s.active).length}.</desc>`,
  ];
  if (opts.background) out.push(`  <rect id="canvas" width="${num(canvas.widthMm)}" height="${num(canvas.heightMm)}" fill="${canvas.canvasColor}"/>`);
  let i = 0;
  for (const [colorId, lines] of groups) {
    const c = colorById.get(colorId);
    const stroke = opts.stroke === false ? "" : ` stroke="#00000055" stroke-width="0.08"`;
    out.push(`  <g id="color-${++i}" data-color-name="${esc(c?.name ?? "Unknown")}" fill="${c?.hex ?? "#888888"}"${stroke}>`);
    out.push(...lines, `  </g>`);
  }
  out.push(`</svg>`, "");
  return out.join("\n");
}
