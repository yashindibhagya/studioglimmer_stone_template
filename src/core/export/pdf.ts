/**
 * Production PDF: a summary page followed by the template at true physical size,
 * tiled across pages when the canvas is larger than the paper.
 */
import { clip, endPath, PDFDocument, type PDFFont, type PDFPage, popGraphicsState, pushGraphicsState, rectangle, rgb, StandardFonts } from "pdf-lib";
import { contrastText, hexToRgb } from "../color";
import { computeStats } from "../stats";
import { PT_PER_MM } from "../units";
import type { ExportDesign } from "./model";

export type PageSizeName = "A4" | "A3" | "Letter";
export const PAGE_SIZES_MM: Record<PageSizeName, [number, number]> = { A4: [210, 297], A3: [297, 420], Letter: [215.9, 279.4] };

export interface PdfOptions {
  pageSize: PageSizeName;
  landscape: boolean;
  /** Unprintable border most printers need. */
  pageMarginMm: number;
  /** How much neighbouring tiles repeat, to help line them up. */
  overlapMm: number;
  /** Print the colour code inside stones large enough to hold it. */
  labels: boolean;
  /** Fill stones with their colour (true) or draw outlines only (false). */
  fill: boolean;
  /** Printer calibration: 1 = none. From the calibration page: expected ÷ measured. */
  scaleX: number;
  scaleY: number;
  wastagePercent: number;
}

export const DEFAULT_PDF_OPTIONS: PdfOptions = {
  pageSize: "A4", landscape: false, pageMarginMm: 10, overlapMm: 5, labels: true, fill: true, scaleX: 1, scaleY: 1, wastagePercent: 10,
};

const HEADER_MM = 9;
const FOOTER_MM = 12;

export interface Tile {
  col: number;
  row: number;
  /** Region of the canvas shown on this page, in canvas millimetres. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TilePlan {
  cols: number;
  rows: number;
  /** Canvas millimetres that fit on one page. */
  tileW: number;
  tileH: number;
  tiles: Tile[];
}

/** Splits a canvas into page-sized tiles that overlap by `overlapMm`. */
export function planTiles(canvasW: number, canvasH: number, usableW: number, usableH: number, overlapMm: number): TilePlan {
  if (usableW <= overlapMm || usableH <= overlapMm) throw new Error("The page is too small for this margin and overlap.");
  const count = (total: number, usable: number) => (total <= usable + 1e-6 ? 1 : Math.ceil((total - overlapMm) / (usable - overlapMm) - 1e-9));
  const cols = count(canvasW, usableW);
  const rows = count(canvasH, usableH);
  const tiles: Tile[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * (usableW - overlapMm);
      const y = row * (usableH - overlapMm);
      tiles.push({ col, row, x, y, w: Math.min(usableW, canvasW - x), h: Math.min(usableH, canvasH - y) });
    }
  }
  return { cols, rows, tileW: usableW, tileH: usableH, tiles };
}

/** Canvas millimetres → PDF points on a tile page. PDF's origin is bottom-left, so y is flipped. */
export function canvasToPage(xMm: number, yMm: number, tile: Tile, o: { pageHeightMm: number; originXMm: number; originYMm: number; scaleX: number; scaleY: number }): { x: number; y: number } {
  return {
    x: (o.originXMm + (xMm - tile.x) * o.scaleX) * PT_PER_MM,
    y: (o.pageHeightMm - o.originYMm - (yMm - tile.y) * o.scaleY) * PT_PER_MM,
  };
}

/** Standard PDF fonts only cover Latin-1; anything else would make the export fail. */
function safe(text: string): string {
  return text.replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
}

function pdfColor(hex: string) {
  const { r, g, b } = hexToRgb(hex);
  return rgb(r / 255, g / 255, b / 255);
}

/** A, B, … Z, AA, AB … one short code per colour, printed in stones and in the legend. */
export function colorCode(index: number): string {
  let s = "";
  for (let n = index; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s;
  return s;
}

const mm = (v: number) => v * PT_PER_MM;
const INK = rgb(0.1, 0.1, 0.1);
const GREY = rgb(0.45, 0.45, 0.45);

/** A ruler with millimetre ticks, so a printout can be checked against a real ruler. */
function drawRuler(page: PDFPage, font: PDFFont, xMm: number, yFromTopMm: number, lengthMm: number, pageHeightMm: number, scaleX = 1): void {
  const y = mm(pageHeightMm - yFromTopMm);
  page.drawLine({ start: { x: mm(xMm), y }, end: { x: mm(xMm + lengthMm * scaleX), y }, thickness: 0.6, color: INK });
  for (let t = 0; t <= lengthMm; t++) {
    const len = t % 10 === 0 ? 3 : t % 5 === 0 ? 2 : 1.2;
    const x = mm(xMm + t * scaleX);
    page.drawLine({ start: { x, y }, end: { x, y: y + mm(len) }, thickness: t % 10 === 0 ? 0.6 : 0.3, color: INK });
    if (t % 10 === 0) page.drawText(String(t), { x: x + 1, y: y + mm(3.2), size: 5.5, font, color: INK });
  }
  page.drawText("mm - check with a ruler: print at 100% / actual size", { x: mm(xMm + lengthMm * scaleX + 3), y: y + 1, size: 6, font, color: GREY });
}

export interface PdfResult {
  bytes: Uint8Array;
  plan: TilePlan;
  pageCount: number;
}

export async function buildPdf(design: ExportDesign, options: Partial<PdfOptions> = {}): Promise<PdfResult> {
  const o = { ...DEFAULT_PDF_OPTIONS, ...options };
  if (!(o.scaleX > 0.5 && o.scaleX < 2 && o.scaleY > 0.5 && o.scaleY < 2)) throw new Error("The print calibration is out of range.");
  const [pw, ph] = o.landscape ? [PAGE_SIZES_MM[o.pageSize][1], PAGE_SIZES_MM[o.pageSize][0]] : PAGE_SIZES_MM[o.pageSize];
  const { canvas } = design;
  const stones = design.stones.filter((s) => s.active);
  // Usable area in canvas millimetres (calibration changes how much canvas fits on a page).
  const usableW = (pw - 2 * o.pageMarginMm) / o.scaleX;
  const usableH = (ph - 2 * o.pageMarginMm - HEADER_MM - FOOTER_MM) / o.scaleY;
  const plan = planTiles(canvas.widthMm, canvas.heightMm, usableW, usableH, o.overlapMm);

  const pdf = await PDFDocument.create();
  pdf.setTitle(safe(`${design.projectName} - rhinestone template`));
  pdf.setCreator("Glimmer Studio");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pageSize: [number, number] = [mm(pw), mm(ph)];

  const stats = computeStats(stones, design.sizes, design.colors, o.wastagePercent);
  const codeByColor = new Map(stats.byColor.map((c, i) => [c.id, colorCode(i)]));
  const colorById = new Map(design.colors.map((c) => [c.id, c]));

  // ---- Summary pages -------------------------------------------------------
  let page = pdf.addPage(pageSize);
  let cursor = o.pageMarginMm + 8; // mm from the top
  const left = o.pageMarginMm;
  const text = (s: string, xMm: number, size = 9, f: PDFFont = font, color = INK) =>
    page.drawText(safe(s), { x: mm(xMm), y: mm(ph - cursor), size, font: f, color });
  const newPageIfNeeded = (needMm: number) => {
    if (cursor + needMm > ph - o.pageMarginMm) {
      page = pdf.addPage(pageSize);
      cursor = o.pageMarginMm + 8;
    }
  };

  text(design.projectName, left, 18, bold);
  cursor += 7;
  text("Rhinestone production template - Glimmer Studio", left, 9, font, GREY);
  cursor += 9;
  const facts: Array<[string, string]> = [
    ["Canvas", `${canvas.widthMm} x ${canvas.heightMm} mm  (${(canvas.widthMm / 10).toFixed(1)} x ${(canvas.heightMm / 10).toFixed(1)} cm)`],
    ["Total stones", stats.total.toLocaleString("en")],
    ["Colours / sizes", `${stats.colorCount} / ${stats.sizeCount}`],
    ["Purchase quantity", `${stats.purchaseTotal.toLocaleString("en")} (includes ${o.wastagePercent}% wastage)`],
    ["Template pages", `${plan.tiles.length} (${plan.cols} across x ${plan.rows} down, ${o.overlapMm} mm overlap)`],
  ];
  for (const [k, v] of facts) {
    text(k, left, 9, bold);
    text(v, left + 38, 9);
    cursor += 5.2;
  }
  cursor += 4;
  text("Print at 100% (\"Actual size\"). Do not use \"Fit to page\". Then measure this ruler:", left, 8, font, GREY);
  cursor += 9;
  drawRuler(page, font, left, cursor, 100, ph, o.scaleX);
  cursor += 10;

  text("Stones by colour and size", left, 11, bold);
  cursor += 6;
  const cols = [left, left + 12, left + 22, left + 82, left + 108, left + 134, left + 160];
  const header = () => {
    ["Code", "", "Colour", "Size", "Diameter", "Stones", "To buy"].forEach((h, i) => text(h, cols[i], 8, bold, GREY));
    cursor += 1.5;
    page.drawLine({ start: { x: mm(left), y: mm(ph - cursor) }, end: { x: mm(pw - o.pageMarginMm), y: mm(ph - cursor) }, thickness: 0.4, color: GREY });
    cursor += 4.5;
  };
  header();
  for (const row of stats.byCombo) {
    if (cursor + 6 > ph - o.pageMarginMm) {
      newPageIfNeeded(1000);
      header();
    }
    text(codeByColor.get(row.colorId) ?? "", cols[0], 9, bold);
    page.drawCircle({ x: mm(cols[1] + 2), y: mm(ph - cursor + 1.1), size: mm(1.8), color: pdfColor(row.hex), borderColor: INK, borderWidth: 0.3 });
    text(row.colorName, cols[2]);
    text(row.sizeName, cols[3]);
    text(`${row.diameterMm} mm`, cols[4]);
    text(row.count.toLocaleString("en"), cols[5]);
    text(row.purchase.toLocaleString("en"), cols[6]);
    cursor += 5.2;
  }
  cursor += 1;
  newPageIfNeeded(8);
  text("Total", cols[2], 9, bold);
  text(stats.total.toLocaleString("en"), cols[5], 9, bold);
  text(stats.purchaseTotal.toLocaleString("en"), cols[6], 9, bold);
  cursor += 10;

  // Page map, so the tiles can be assembled in order.
  if (plan.tiles.length > 1) {
    newPageIfNeeded(60);
    text("Page layout", left, 11, bold);
    cursor += 4;
    const k = Math.min(50 / canvas.heightMm, 90 / canvas.widthMm);
    for (const t of plan.tiles) {
      page.drawRectangle({ x: mm(left + t.x * k), y: mm(ph - cursor - (t.y + t.h) * k), width: mm(t.w * k), height: mm(t.h * k), borderColor: INK, borderWidth: 0.4 });
      page.drawText(`${String.fromCharCode(65 + t.row)}${t.col + 1}`, { x: mm(left + (t.x + t.w / 2) * k) - 4, y: mm(ph - cursor - (t.y + t.h / 2) * k) - 3, size: 8, font: bold, color: INK });
    }
  }

  // ---- Template pages ------------------------------------------------------
  const originX = o.pageMarginMm;
  const originY = o.pageMarginMm + HEADER_MM;
  for (const tile of plan.tiles) {
    const p = pdf.addPage(pageSize);
    const place = { pageHeightMm: ph, originXMm: originX, originYMm: originY, scaleX: o.scaleX, scaleY: o.scaleY };
    const tl = canvasToPage(tile.x, tile.y, tile, place);
    const br = canvasToPage(tile.x + tile.w, tile.y + tile.h, tile, place);
    const name = `${String.fromCharCode(65 + tile.row)}${tile.col + 1}`;
    p.drawText(safe(`${design.projectName}  -  page ${name} of ${plan.cols} x ${plan.rows}  -  print at 100%`), { x: mm(originX), y: mm(ph - o.pageMarginMm - 5), size: 8, font: bold, color: INK });
    p.drawText(`Shows canvas x ${tile.x.toFixed(1)}-${(tile.x + tile.w).toFixed(1)} mm, y ${tile.y.toFixed(1)}-${(tile.y + tile.h).toFixed(1)} mm`, { x: mm(originX), y: mm(ph - o.pageMarginMm - 8.2), size: 6, font, color: GREY });

    // Stones, clipped to the tile so nothing spills into the page margin.
    p.pushOperators(pushGraphicsState(), rectangle(tl.x, br.y, br.x - tl.x, tl.y - br.y), clip(), endPath());
    p.drawRectangle({ x: tl.x, y: br.y, width: br.x - tl.x, height: tl.y - br.y, color: o.fill ? pdfColor(canvas.canvasColor) : rgb(1, 1, 1) });
    const scale = (o.scaleX + o.scaleY) / 2;
    for (const s of stones) {
      const r = s.d / 2;
      if (s.x + r < tile.x || s.x - r > tile.x + tile.w || s.y + r < tile.y || s.y - r > tile.y + tile.h) continue;
      const c = colorById.get(s.colorId);
      const hex = c?.hex ?? "#888888";
      const at = canvasToPage(s.x, s.y, tile, place);
      p.drawEllipse({
        x: at.x, y: at.y, xScale: mm(r * o.scaleX), yScale: mm(r * o.scaleY),
        color: o.fill ? pdfColor(hex) : undefined,
        borderColor: o.fill ? rgb(0.5, 0.5, 0.5) : pdfColor(contrastText("#ffffff") === "#111111" ? "#111111" : hex),
        borderWidth: o.fill ? 0.15 : 0.35,
      });
      if (o.labels && s.d * scale >= 2.4) {
        const code = codeByColor.get(s.colorId) ?? "";
        const size = mm(s.d * scale) * (code.length > 1 ? 0.42 : 0.55);
        const width = font.widthOfTextAtSize(code, size);
        p.drawText(code, { x: at.x - width / 2, y: at.y - size * 0.35, size, font, color: o.fill ? pdfColor(contrastText(hex)) : INK });
      }
    }
    p.pushOperators(popGraphicsState());
    p.drawRectangle({ x: tl.x, y: br.y, width: br.x - tl.x, height: tl.y - br.y, borderColor: INK, borderWidth: 0.5 });

    // Alignment marks: where this page overlaps its neighbours.
    const dash = { thickness: 0.4, color: rgb(0.85, 0.1, 0.1), dashArray: [3, 2] };
    if (tile.col > 0) {
      const x = canvasToPage(tile.x + o.overlapMm, 0, tile, place).x;
      p.drawLine({ start: { x, y: tl.y + mm(3) }, end: { x, y: br.y - mm(3) }, ...dash });
    }
    if (tile.row > 0) {
      const y = canvasToPage(0, tile.y + o.overlapMm, tile, place).y;
      p.drawLine({ start: { x: tl.x - mm(3), y }, end: { x: br.x + mm(3), y }, ...dash });
    }
    for (const [cx, cy, dx, dy] of [[tl.x, tl.y, -1, 1], [br.x, tl.y, 1, 1], [tl.x, br.y, -1, -1], [br.x, br.y, 1, -1]] as const) {
      p.drawLine({ start: { x: cx + dx * mm(1), y: cy }, end: { x: cx + dx * mm(5), y: cy }, thickness: 0.5, color: INK });
      p.drawLine({ start: { x: cx, y: cy + dy * mm(1) }, end: { x: cx, y: cy + dy * mm(5) }, thickness: 0.5, color: INK });
    }
    drawRuler(p, font, originX, ph - o.pageMarginMm - 1, Math.min(50, Math.floor(pw - 2 * o.pageMarginMm - 75)), ph, o.scaleX);
  }

  return { bytes: await pdf.save(), plan, pageCount: pdf.getPageCount() };
}

/** A page for checking a printer: a 100 mm square and two rulers. Measure them and enter the results in Settings. */
export async function buildCalibrationPdf(pageSizeName: PageSizeName = "A4"): Promise<Uint8Array> {
  const [pw, ph] = PAGE_SIZES_MM[pageSizeName];
  const pdf = await PDFDocument.create();
  pdf.setTitle("Glimmer Studio print calibration");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([mm(pw), mm(ph)]);
  page.drawText("Print calibration", { x: mm(20), y: mm(ph - 22), size: 18, font: bold, color: INK });
  const lines = [
    "1. Print this page at 100% (\"Actual size\"), with \"Fit to page\" switched off.",
    "2. Measure the square below with a ruler. Each side should be exactly 100 mm.",
    "3. If it is not, enter the measured width and height in Settings > Print calibration.",
  ];
  lines.forEach((l, i) => page.drawText(l, { x: mm(20), y: mm(ph - 32 - i * 5), size: 9, font, color: INK }));
  const top = 60;
  page.drawRectangle({ x: mm(20), y: mm(ph - top - 100), width: mm(100), height: mm(100), borderColor: INK, borderWidth: 0.6 });
  page.drawText("100 mm x 100 mm", { x: mm(52), y: mm(ph - top - 52), size: 10, font, color: GREY });
  page.drawLine({ start: { x: mm(20), y: mm(ph - top - 50) }, end: { x: mm(120), y: mm(ph - top - 50) }, thickness: 0.2, color: GREY });
  page.drawLine({ start: { x: mm(70), y: mm(ph - top) }, end: { x: mm(70), y: mm(ph - top - 100) }, thickness: 0.2, color: GREY });
  drawRuler(page, font, 20, top + 125, 150, ph);
  // Sample stone holes at common diameters.
  page.drawText("Stone diameters (mm):", { x: mm(20), y: mm(ph - top - 140), size: 9, font: bold, color: INK });
  [2, 2.8, 3.1, 4, 4.7, 6.4].forEach((d, i) => {
    page.drawCircle({ x: mm(30 + i * 16), y: mm(ph - top - 150), size: mm(d / 2), borderColor: INK, borderWidth: 0.3 });
    page.drawText(String(d), { x: mm(27.5 + i * 16), y: mm(ph - top - 159), size: 7, font, color: GREY });
  });
  return pdf.save();
}
