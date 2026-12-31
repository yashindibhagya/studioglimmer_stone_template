import { stoneLabel } from "../types";
import { num, type ExportDesign } from "./model";

export const CSV_HEADER = ["stone_id", "x_mm", "y_mm", "diameter_mm", "size", "color", "color_name"] as const;

function cell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** One row per active stone, in millimetres from the canvas's top-left corner. */
export function buildCsv(design: ExportDesign): string {
  const colorById = new Map(design.colors.map((c) => [c.id, c]));
  const sizeById = new Map(design.sizes.map((s) => [s.id, s]));
  const rows = [CSV_HEADER.join(",")];
  for (const s of design.stones) {
    if (!s.active) continue;
    const c = colorById.get(s.colorId);
    rows.push([
      stoneLabel(s.id), num(s.x), num(s.y), num(s.d, 4),
      cell(sizeById.get(s.sizeId)?.name ?? ""), c?.hex ?? "", cell(c?.name ?? ""),
    ].join(","));
  }
  return rows.join("\r\n") + "\r\n";
}

/** Minimal CSV reader (quoted fields supported), used to check exports against the design. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (ch !== "\r") field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}
