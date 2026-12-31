import type { ComboRow } from "./stats";

export interface InventoryRow {
  id: string;
  stoneSizeId: string;
  stoneColorId: string;
  availableQuantity: number;
  unitCost: number;
  packQuantity: number;
  supplier: string;
}

export interface RequirementRow extends ComboRow {
  inventoryId: string | null;
  available: number;
  /** Stones missing to build the design as drawn. */
  shortage: number;
  /** Stones to buy so stock covers the design plus wastage. */
  additional: number;
  /** `additional` rounded up to whole packs. */
  packs: number;
  buyQuantity: number;
  unitCost: number;
  purchaseCost: number;
  supplier: string;
}

export interface RequirementSummary {
  rows: RequirementRow[];
  totalShortage: number;
  totalAdditional: number;
  totalPurchaseCost: number;
  /** True when at least one combination has no unit cost, so the cost is incomplete. */
  missingCosts: boolean;
}

/** Compares what a design needs with what is in stock. Reading only: stock is never changed here. */
export function compareWithInventory(combos: readonly ComboRow[], inventory: readonly InventoryRow[]): RequirementSummary {
  const byKey = new Map(inventory.map((r) => [`${r.stoneColorId}|${r.stoneSizeId}`, r]));
  let missingCosts = false;
  const rows = combos.map((c): RequirementRow => {
    const inv = byKey.get(`${c.colorId}|${c.sizeId}`);
    const available = inv?.availableQuantity ?? 0;
    const pack = Math.max(1, inv?.packQuantity ?? 1);
    const additional = Math.max(0, c.purchase - available);
    const packs = Math.ceil(additional / pack);
    const unitCost = inv?.unitCost ?? 0;
    if (unitCost <= 0) missingCosts = true;
    return {
      ...c,
      inventoryId: inv?.id ?? null,
      available,
      shortage: Math.max(0, c.count - available),
      additional,
      packs,
      buyQuantity: packs * pack,
      unitCost,
      purchaseCost: packs * pack * unitCost,
      supplier: inv?.supplier ?? "",
    };
  });
  return {
    rows,
    totalShortage: rows.reduce((s, r) => s + r.shortage, 0),
    totalAdditional: rows.reduce((s, r) => s + r.additional, 0),
    totalPurchaseCost: rows.reduce((s, r) => s + r.purchaseCost, 0),
    missingCosts,
  };
}
