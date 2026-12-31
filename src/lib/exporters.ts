"use client";
import type { CostBreakdown, CostInputs } from "@/core/cost";
import { buildCsv } from "@/core/export/csv";
import { buildProjectJson, type ProjectJsonInput } from "@/core/export/json";
import { filterStones, layerSuffix, slug, type ExportDesign, type LayerFilter } from "@/core/export/model";
import type { PdfOptions } from "@/core/export/pdf";
import { buildSvg } from "@/core/export/svg";
import type { RequirementSummary } from "@/core/inventory";
import type { DesignStats } from "@/core/stats";
import { downloadBlob } from "./image-client";
import { canvasToBlob, renderDesign } from "./render";

export type ExportKind = "svg" | "pdf" | "png" | "csv" | "xlsx" | "json";

export interface ExportContext {
  design: ExportDesign;
  layer: LayerFilter;
  pdf: Partial<PdfOptions>;
  /** PNG resolution in dots per inch. */
  pngDpi: number;
  pngBackground: boolean;
  /** Full project data for JSON. */
  json: ProjectJsonInput;
  report: { stats: DesignStats; requirements: RequirementSummary; costInputs: CostInputs; cost: CostBreakdown; currency: string };
}

const MAX_PNG_SIDE = 12000;

/** Builds the requested file and hands it to the browser as a download. Returns the file name. */
export async function exportDesign(kind: ExportKind, ctx: ExportContext): Promise<string> {
  const design: ExportDesign = { ...ctx.design, stones: filterStones(ctx.design.stones, ctx.layer) };
  if (design.stones.length === 0 && kind !== "json") throw new Error("There are no stones to export in this selection.");
  const base = `${slug(design.projectName)}${layerSuffix(ctx.design, ctx.layer)}`;
  let blob: Blob;
  let name: string;
  switch (kind) {
    case "svg":
      blob = new Blob([buildSvg(design)], { type: "image/svg+xml" });
      name = `${base}.svg`;
      break;
    case "csv":
      blob = new Blob([buildCsv(design)], { type: "text/csv" });
      name = `${base}-stones.csv`;
      break;
    case "json":
      blob = new Blob([JSON.stringify(buildProjectJson(ctx.layer.kind === "all" ? ctx.json : { ...ctx.json, stones: design.stones }), null, 1)], { type: "application/json" });
      name = `${base}.json`;
      break;
    case "png": {
      const hexById = new Map(design.colors.map((c) => [c.id, c.hex]));
      const longSide = Math.max(design.canvas.widthMm, design.canvas.heightMm);
      const pxPerMm = Math.min(ctx.pngDpi / 25.4, MAX_PNG_SIDE / longSide);
      const canvas = renderDesign(design.stones, (id) => hexById.get(id) ?? "#888888", design.canvas, pxPerMm, ctx.pngBackground ? design.canvas.canvasColor : null);
      blob = await canvasToBlob(canvas);
      name = `${base}-${Math.round(pxPerMm * 25.4)}dpi.png`;
      break;
    }
    case "pdf": {
      const { buildPdf } = await import("@/core/export/pdf");
      const { bytes } = await buildPdf(design, ctx.pdf);
      blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
      name = `${base}-template.pdf`;
      break;
    }
    case "xlsx": {
      const { buildXlsx } = await import("@/core/export/xlsx");
      const buffer = await buildXlsx({ design: ctx.design, ...ctx.report, includeStones: ctx.design.stones.length <= 100_000 });
      blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      name = `${slug(design.projectName)}-production-report.xlsx`;
      break;
    }
  }
  downloadBlob(blob, name);
  return name;
}
