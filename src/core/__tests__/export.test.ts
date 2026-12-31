import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { computeCost, DEFAULT_COSTS } from "../cost";
import { buildCsv, CSV_HEADER, parseCsv } from "../export/csv";
import { buildProjectJson, parseProjectJson } from "../export/json";
import { filterStones, type ExportDesign } from "../export/model";
import { buildCalibrationPdf, buildPdf, canvasToPage, colorCode, planTiles } from "../export/pdf";
import { buildSvg } from "../export/svg";
import { buildXlsx } from "../export/xlsx";
import { compareWithInventory } from "../inventory";
import { generatePlacement } from "../placement/engine";
import { computeStats } from "../stats";
import { DEFAULT_ADJUSTMENTS, DEFAULT_CANVAS, type Stone } from "../types";
import { fitImageRect, PT_PER_MM } from "../units";
import { COLORS, settings, SIZES, testImage } from "./helpers";

const canvas = { ...DEFAULT_CANVAS, widthMm: 300, heightMm: 400, marginMm: 5 };
const placement = settings({ mode: "mixed", sizeMode: "auto" });
const generated = generatePlacement({ raster: testImage(300, 400), canvas, imageRect: fitImageRect(0.75, canvas, "contain"), sizes: SIZES, palette: COLORS, settings: placement }).stones;
const all: Stone[] = generated.map((s, i) => (i % 97 === 0 ? { ...s, active: false } : s));
const design: ExportDesign = { projectName: 'Test "Car" <1>, ට', canvas, sizes: SIZES, colors: COLORS, stones: all.filter((s) => s.active) };

describe("SVG export", () => {
  const svg = buildSvg(design);
  it("has the physical canvas size in millimetres and a 1:1 viewBox", () => {
    expect(svg).toContain('width="300mm" height="400mm" viewBox="0 0 300 400"');
  });
  it("contains one circle per active stone with exact coordinates and radius", () => {
    const circles = [...svg.matchAll(/<circle id="(ST-\d+)" cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)];
    expect(circles).toHaveLength(design.stones.length);
    const byId = new Map(design.stones.map((s) => [`ST-${String(s.id).padStart(5, "0")}`, s]));
    for (const [, id, cx, cy, r] of circles) {
      const s = byId.get(id)!;
      expect(Number(cx)).toBe(s.x);
      expect(Number(cy)).toBe(s.y);
      expect(Number(r)).toBeCloseTo(s.d / 2, 6);
    }
    expect(new Set(circles.map((c) => c[1])).size).toBe(circles.length);
  });
  it("groups by colour and escapes text", () => {
    expect(svg).toContain('fill="#090909"');
    expect(svg).toContain("Test &quot;Car&quot; &lt;1&gt;");
  });
  it("exports a single colour layer", () => {
    const layer = buildSvg({ ...design, stones: filterStones(design.stones, { kind: "color", id: "red" }) });
    expect(layer).toContain('fill="#c8102e"');
    expect(layer).not.toContain('fill="#1f4fbf"');
  });
});

describe("CSV export", () => {
  it("matches the design row for row", () => {
    const rows = parseCsv(buildCsv(design));
    expect(rows[0]).toEqual([...CSV_HEADER]);
    expect(rows.length - 1).toBe(design.stones.length);
    design.stones.forEach((s, i) => {
      const [id, x, y, d, size, hex, name] = rows[i + 1];
      expect(id).toBe(`ST-${String(s.id).padStart(5, "0")}`);
      expect(Number(x)).toBe(s.x);
      expect(Number(y)).toBe(s.y);
      expect(Number(d)).toBe(s.d);
      expect(size).toBe(SIZES.find((z) => z.id === s.sizeId)!.name);
      expect(hex).toBe(COLORS.find((c) => c.id === s.colorId)!.hex);
      expect(name).toBe(COLORS.find((c) => c.id === s.colorId)!.name);
    });
  });
  it("quotes names containing commas", () => {
    const csv = buildCsv({ ...design, colors: COLORS.map((c) => ({ ...c, name: `${c.name}, "AB"` })), stones: design.stones.slice(0, 1) });
    expect(parseCsv(csv)[1][6]).toMatch(/, "AB"$/);
  });
});

describe("JSON export", () => {
  it("round-trips the whole project, including deleted stones", () => {
    const input = { projectName: design.projectName, status: "COMPLETED", canvas, adjustments: DEFAULT_ADJUSTMENTS, placement, wastagePercent: 12, sizes: SIZES, colors: COLORS, stones: all };
    const text = JSON.stringify(buildProjectJson(input));
    const back = parseProjectJson(text);
    expect(back.stones).toEqual(all);
    expect(back.sizes).toEqual(SIZES);
    expect(back.colors.map((c) => [c.id, c.name, c.hex])).toEqual(COLORS.map((c) => [c.id, c.name, c.hex]));
    expect(back.canvas).toEqual(canvas);
    expect(back.placement).toEqual(placement);
    expect(back.wastagePercent).toBe(12);
    expect(JSON.stringify(buildProjectJson(back, new Date(0)))).toBe(JSON.stringify(buildProjectJson(input, new Date(0))));
  });
  it("uses the documented stone fields", () => {
    const first = buildProjectJson({ projectName: "x", canvas, sizes: SIZES, colors: COLORS, stones: all.slice(1, 2) }).stones[0];
    expect(Object.keys(first)).toEqual(expect.arrayContaining(["stone_id", "x_mm", "y_mm", "diameter_mm", "size", "color", "color_name", "rotation"]));
  });
  it("rejects files that are not projects", () => {
    expect(() => parseProjectJson("{oops")).toThrow(/not valid JSON/);
    expect(() => parseProjectJson('{"format":"other"}')).toThrow(/not a Glimmer Studio/);
  });
});

describe("PDF export", () => {
  it("converts millimetres to points at true scale", () => {
    const tile = { col: 0, row: 0, x: 100, y: 50, w: 190, h: 256 };
    const o = { pageHeightMm: 297, originXMm: 10, originYMm: 19, scaleX: 1, scaleY: 1 };
    const a = canvasToPage(100, 50, tile, o), b = canvasToPage(200, 150, tile, o);
    expect(a.x).toBeCloseTo(10 * PT_PER_MM, 8);
    expect(a.y).toBeCloseTo((297 - 19) * PT_PER_MM, 8);
    expect((b.x - a.x) / PT_PER_MM).toBeCloseTo(100, 8); // 100 mm on the canvas = 100 mm on paper
    expect((a.y - b.y) / PT_PER_MM).toBeCloseTo(100, 8);
    const cal = canvasToPage(200, 150, tile, { ...o, scaleX: 100 / 99 });
    expect((cal.x - a.x) / PT_PER_MM).toBeCloseTo(100 * (100 / 99), 8);
  });
  it("tiles large canvases so every part is covered, with overlap", () => {
    const plan = planTiles(300, 400, 190, 256, 5);
    expect([plan.cols, plan.rows]).toEqual([2, 2]);
    const last = plan.tiles.at(-1)!;
    expect(last.x + last.w).toBeCloseTo(300, 8);
    expect(last.y + last.h).toBeCloseTo(400, 8);
    expect(plan.tiles[1].x).toBe(185);
    expect(planTiles(100, 150, 190, 256, 5).tiles).toHaveLength(1);
    expect(planTiles(190, 256, 190, 256, 5).tiles).toHaveLength(1);
    expect(planTiles(191, 256, 190, 256, 5).cols).toBe(2);
  });
  it("produces A4 pages: a summary plus one page per tile", async () => {
    const { bytes, plan, pageCount } = await buildPdf(design, { pageSize: "A4" });
    const doc = await PDFDocument.load(bytes);
    expect(pageCount).toBe(doc.getPageCount());
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1 + plan.tiles.length);
    for (const p of doc.getPages()) {
      expect(p.getWidth() / PT_PER_MM).toBeCloseTo(210, 6);
      expect(p.getHeight() / PT_PER_MM).toBeCloseTo(297, 6);
    }
    expect(plan.tiles).toHaveLength(4);
  }, 30000);
  it("fits a small design on one template page and builds a calibration page", async () => {
    const small: ExportDesign = { ...design, canvas: { ...canvas, widthMm: 80, heightMm: 160 }, stones: design.stones.filter((s) => s.x < 75 && s.y < 155) };
    const { plan, pageCount } = await buildPdf(small, { labels: false, fill: false });
    expect(plan.tiles).toHaveLength(1);
    expect(pageCount).toBe(2);
    const cal = await PDFDocument.load(await buildCalibrationPdf());
    expect(cal.getPageCount()).toBe(1);
  });
  it("names colours A, B, ... AA", () => {
    expect([0, 1, 25, 26, 27].map(colorCode)).toEqual(["A", "B", "Z", "AA", "AB"]);
  });
});

describe("XLSX export", () => {
  it("writes totals that match the stone records", async () => {
    const stats = computeStats(design.stones, SIZES, COLORS, 10);
    const requirements = compareWithInventory(stats.byCombo, []);
    const cost = computeCost(requirements.rows, DEFAULT_COSTS);
    const buffer = await buildXlsx({ design, stats, requirements, costInputs: DEFAULT_COSTS, cost, currency: "LKR", includeStones: true });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "Colours", "Sizes", "Colour x Size", "Inventory", "Costs", "Stones"]);
    const column = (name: string, col: number) => {
      const ws = wb.getWorksheet(name)!;
      const values: number[] = [];
      ws.eachRow((row, n) => { if (n > 1 && n < ws.rowCount) values.push(Number(row.getCell(col).value)); });
      return { sum: values.reduce((a, b) => a + b, 0), total: Number(ws.getRow(ws.rowCount).getCell(col).value) };
    };
    const active = design.stones.length;
    for (const [name, col] of [["Colours", 3], ["Sizes", 3], ["Colour x Size", 4]] as const) {
      const c = column(name, col);
      expect(c.sum).toBe(active);
      expect(c.total).toBe(active);
    }
    expect(wb.getWorksheet("Summary")!.getRow(5).getCell(2).value).toBe(active);
    expect(wb.getWorksheet("Stones")!.rowCount).toBe(active + 1);
    expect(column("Colour x Size", 6).total).toBe(stats.purchaseTotal);
  });
});
