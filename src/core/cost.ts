import type { RequirementRow } from "./inventory";

/** Every figure is entered by the user; nothing here is assumed. */
export interface CostInputs {
  canvas: number;
  glue: number;
  otherMaterials: number;
  packaging: number;
  labour: number;
  delivery: number;
  /** Mark-up over production cost used for the suggested price. */
  markupPercent: number;
  /** Optional price the user actually charges; overrides the suggestion for profit figures. */
  sellingPrice: number | null;
}

export const DEFAULT_COSTS: CostInputs = {
  canvas: 0, glue: 0, otherMaterials: 0, packaging: 0, labour: 0, delivery: 0, markupPercent: 50, sellingPrice: null,
};

export interface CostBreakdown {
  stoneCost: number;
  wastageCost: number;
  materialCost: number;
  productionCost: number;
  costPerStone: number;
  costPerCanvas: number;
  suggestedPrice: number;
  sellingPrice: number;
  profit: number;
  /** Profit as a share of the selling price, 0–100. */
  marginPercent: number;
}

export function computeCost(rows: readonly Pick<RequirementRow, "count" | "purchase" | "unitCost">[], input: CostInputs): CostBreakdown {
  const n = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
  let stoneCost = 0, wastageCost = 0, stones = 0;
  for (const r of rows) {
    stones += r.count;
    stoneCost += r.count * n(r.unitCost);
    wastageCost += Math.max(0, r.purchase - r.count) * n(r.unitCost);
  }
  const materialCost = stoneCost + wastageCost + n(input.canvas) + n(input.glue) + n(input.otherMaterials) + n(input.packaging);
  const productionCost = materialCost + n(input.labour) + n(input.delivery);
  const suggestedPrice = productionCost * (1 + n(input.markupPercent) / 100);
  const sellingPrice = input.sellingPrice != null && input.sellingPrice > 0 ? input.sellingPrice : suggestedPrice;
  const profit = sellingPrice - productionCost;
  return {
    stoneCost, wastageCost, materialCost, productionCost,
    costPerStone: stones ? productionCost / stones : 0,
    costPerCanvas: productionCost,
    suggestedPrice, sellingPrice, profit,
    marginPercent: sellingPrice > 0 ? (profit / sellingPrice) * 100 : 0,
  };
}

export function formatMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}
