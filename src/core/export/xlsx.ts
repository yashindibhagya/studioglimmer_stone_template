import ExcelJS from "exceljs";
import type { CostBreakdown, CostInputs } from "../cost";
import type { RequirementSummary } from "../inventory";
import type { DesignStats } from "../stats";
import { stoneLabel } from "../types";
import type { ExportDesign } from "./model";

export interface XlsxInput {
  design: ExportDesign;
  stats: DesignStats;
  requirements: RequirementSummary;
  costInputs: CostInputs;
  cost: CostBreakdown;
  currency: string;
  /** Add a sheet listing every stone. */
  includeStones?: boolean;
}

function sheet(wb: ExcelJS.Workbook, name: string, columns: Array<{ header: string; key: string; width: number; numFmt?: string }>) {
  const ws = wb.addWorksheet(name);
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width, style: c.numFmt ? { numFmt: c.numFmt } : {} }));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  return ws;
}

/** Production report workbook. Every number comes from the same stats object the screen shows. */
export async function buildXlsx(input: XlsxInput): Promise<ArrayBuffer> {
  const { design, stats, requirements, cost, costInputs, currency } = input;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Glimmer Studio";
  wb.created = new Date();
  const money = `#,##0.00 "${currency.replace(/"/g, "")}"`;
  const pctFmt = '0.0"%"';

  const summary = sheet(wb, "Summary", [{ header: "Item", key: "k", width: 30 }, { header: "Value", key: "v", width: 28 }]);
  summary.addRows([
    { k: "Project", v: design.projectName },
    { k: "Canvas width (mm)", v: design.canvas.widthMm },
    { k: "Canvas height (mm)", v: design.canvas.heightMm },
    { k: "Total stones", v: stats.total },
    { k: "Stone colours", v: stats.colorCount },
    { k: "Stone sizes", v: stats.sizeCount },
    { k: "Wastage (%)", v: stats.wastagePercent },
    { k: "Purchase quantity", v: stats.purchaseTotal },
    { k: "Stones short in stock", v: requirements.totalShortage },
    { k: `Production cost (${currency})`, v: cost.productionCost },
    { k: `Selling price (${currency})`, v: cost.sellingPrice },
  ]);

  const colours = sheet(wb, "Colours", [
    { header: "Colour", key: "name", width: 24 }, { header: "HEX", key: "hex", width: 12 },
    { header: "Stones", key: "count", width: 12 }, { header: "Share", key: "percent", width: 10, numFmt: pctFmt },
  ]);
  stats.byColor.forEach((r) => colours.addRow(r));
  colours.addRow({ name: "Total", count: stats.total, percent: stats.total ? 100 : 0 }).font = { bold: true };

  const sizes = sheet(wb, "Sizes", [
    { header: "Size", key: "name", width: 14 }, { header: "Diameter (mm)", key: "diameterMm", width: 16 },
    { header: "Stones", key: "count", width: 12 }, { header: "Share", key: "percent", width: 10, numFmt: pctFmt },
  ]);
  stats.bySize.forEach((r) => sizes.addRow(r));
  sizes.addRow({ name: "Total", count: stats.total, percent: stats.total ? 100 : 0 }).font = { bold: true };

  const combos = sheet(wb, "Colour x Size", [
    { header: "Colour", key: "colorName", width: 24 }, { header: "Size", key: "sizeName", width: 12 },
    { header: "Diameter (mm)", key: "diameterMm", width: 16 }, { header: "Stones", key: "count", width: 12 },
    { header: "Share", key: "percent", width: 10, numFmt: pctFmt }, { header: "Purchase quantity", key: "purchase", width: 18 },
  ]);
  stats.byCombo.forEach((r) => combos.addRow(r));
  combos.addRow({ colorName: "Total", count: stats.total, purchase: stats.purchaseTotal }).font = { bold: true };

  const inv = sheet(wb, "Inventory", [
    { header: "Colour", key: "colorName", width: 24 }, { header: "Size", key: "sizeName", width: 12 },
    { header: "Required", key: "count", width: 12 }, { header: "With wastage", key: "purchase", width: 14 },
    { header: "Available", key: "available", width: 12 }, { header: "Shortage", key: "shortage", width: 12 },
    { header: "Additional purchase", key: "additional", width: 20 }, { header: "Packs", key: "packs", width: 10 },
    { header: "Buy quantity", key: "buyQuantity", width: 14 }, { header: "Unit cost", key: "unitCost", width: 14, numFmt: money },
    { header: "Purchase cost", key: "purchaseCost", width: 16, numFmt: money }, { header: "Supplier", key: "supplier", width: 22 },
  ]);
  requirements.rows.forEach((r) => inv.addRow(r));
  inv.addRow({ colorName: "Total", count: stats.total, purchase: stats.purchaseTotal, shortage: requirements.totalShortage, additional: requirements.totalAdditional, purchaseCost: requirements.totalPurchaseCost }).font = { bold: true };

  const costs = sheet(wb, "Costs", [{ header: "Item", key: "k", width: 30 }, { header: `Amount (${currency})`, key: "v", width: 22, numFmt: money }]);
  costs.addRows([
    { k: "Stones", v: cost.stoneCost }, { k: "Stone wastage", v: cost.wastageCost },
    { k: "Canvas", v: costInputs.canvas }, { k: "Glue", v: costInputs.glue },
    { k: "Other materials", v: costInputs.otherMaterials }, { k: "Packaging", v: costInputs.packaging },
    { k: "Total material cost", v: cost.materialCost },
    { k: "Labour", v: costInputs.labour }, { k: "Delivery", v: costInputs.delivery },
    { k: "Estimated production cost", v: cost.productionCost },
    { k: "Cost per stone", v: cost.costPerStone }, { k: "Cost per canvas", v: cost.costPerCanvas },
    { k: "Suggested selling price", v: cost.suggestedPrice }, { k: "Selling price used", v: cost.sellingPrice },
    { k: "Profit", v: cost.profit },
  ]);
  costs.addRow({ k: "Profit margin (%)", v: Number(cost.marginPercent.toFixed(2)) }).getCell(2).numFmt = "0.00";

  if (input.includeStones) {
    const colorById = new Map(design.colors.map((c) => [c.id, c]));
    const sizeById = new Map(design.sizes.map((s) => [s.id, s]));
    const st = sheet(wb, "Stones", [
      { header: "Stone ID", key: "id", width: 12 }, { header: "X (mm)", key: "x", width: 10 }, { header: "Y (mm)", key: "y", width: 10 },
      { header: "Diameter (mm)", key: "d", width: 14 }, { header: "Size", key: "size", width: 10 },
      { header: "Colour", key: "hex", width: 10 }, { header: "Colour name", key: "name", width: 22 },
    ]);
    for (const s of design.stones) {
      if (!s.active) continue;
      st.addRow({ id: stoneLabel(s.id), x: s.x, y: s.y, d: s.d, size: sizeById.get(s.sizeId)?.name ?? "", hex: colorById.get(s.colorId)?.hex ?? "", name: colorById.get(s.colorId)?.name ?? "" });
    }
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
