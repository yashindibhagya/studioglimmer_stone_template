import { computeCost } from "@/core/cost";
import { compareWithInventory, type InventoryRow } from "@/core/inventory";
import { calibrationScale, type ProjectConfig, type UserSettings } from "@/core/project";
import { computeStats } from "@/core/stats";
import type { Stone, StoneColorDef, StoneSizeDef } from "@/core/types";
import type { ExportContext } from "./exporters";

export interface ReportData {
  stats: ReturnType<typeof computeStats>;
  requirements: ReturnType<typeof compareWithInventory>;
  cost: ReturnType<typeof computeCost>;
}

/** Quantities, stock comparison and cost, all derived from the same stone list. */
export function buildReport(stones: readonly Stone[], sizes: readonly StoneSizeDef[], colors: readonly StoneColorDef[], config: ProjectConfig, inventory: readonly InventoryRow[]): ReportData {
  const stats = computeStats(stones, sizes, colors, config.wastagePercent);
  const requirements = compareWithInventory(stats.byCombo, inventory);
  return { stats, requirements, cost: computeCost(requirements.rows, config.costs) };
}

export function buildExportContext(args: {
  name: string;
  status?: string;
  config: ProjectConfig;
  sizes: StoneSizeDef[];
  colors: StoneColorDef[];
  stones: Stone[];
  inventory: readonly InventoryRow[];
  settings: UserSettings;
}): Omit<ExportContext, "layer" | "pngDpi" | "pngBackground"> {
  const { config, sizes, colors, stones, settings } = args;
  const used = { sizes: new Set(stones.map((s) => s.sizeId)), colors: new Set(stones.map((s) => s.colorId)) };
  // Export the library entries the design uses or has selected, not the whole library.
  const sizeDefs = sizes.filter((s) => used.sizes.has(s.id) || config.sizeIds.includes(s.id)).map(({ id, name, diameterMm, clearanceMm }) => ({ id, name, diameterMm, clearanceMm }));
  const colorDefs = colors.filter((c) => used.colors.has(c.id) || config.colorIds.includes(c.id)).map(({ id, name, hex, label }) => ({ id, name, hex, label: label ?? null }));
  const report = buildReport(stones, sizeDefs, colorDefs, config, args.inventory);
  return {
    design: { projectName: args.name, canvas: config.canvas, sizes: sizeDefs, colors: colorDefs, stones: stones.filter((s) => s.active) },
    pdf: { pageSize: settings.pageSize, wastagePercent: config.wastagePercent, ...calibrationScale(settings) },
    json: { projectName: args.name, status: args.status, canvas: config.canvas, adjustments: config.adjustments, placement: config.placement, wastagePercent: config.wastagePercent, sizes: sizeDefs, colors: colorDefs, stones },
    report: { ...report, costInputs: config.costs, currency: settings.currency },
  };
}
