import { z } from "zod";
import { normalizeHex } from "@/core/color";

export const nameSchema = z.string().trim().min(1, "Enter a name.").max(120, "Keep the name under 120 characters.");
export const statusSchema = z.enum(["DRAFT", "PROCESSING", "COMPLETED", "ARCHIVED"]);

export const sizeSchema = z.object({
  name: nameSchema.max(30),
  diameterMm: z.number().gt(0.2, "Diameter must be more than 0.2 mm.").max(50, "Diameter must be 50 mm or less."),
  clearanceMm: z.number().min(0, "Clearance cannot be negative.").max(10),
  enabled: z.boolean(),
  isDefault: z.boolean(),
});

export const colorSchema = z.object({
  name: nameSchema.max(60),
  hex: z.string().transform((v, ctx) => {
    const hex = normalizeHex(v);
    if (!hex) {
      ctx.addIssue({ code: "custom", message: "Enter a colour like #c8102e." });
      return z.NEVER;
    }
    return hex;
  }),
  label: z.string().trim().max(60).nullable().optional(),
  enabled: z.boolean(),
});

export const inventorySchema = z.object({
  stoneSizeId: z.string().min(1),
  stoneColorId: z.string().min(1),
  availableQuantity: z.number().int().min(0),
  unitCost: z.number().min(0),
  packQuantity: z.number().int().min(1),
  supplier: z.string().trim().max(120),
});

export const transactionSchema = z.object({
  type: z.enum(["PURCHASE", "PRODUCTION", "ADJUSTMENT"]),
  /** Stones bought (purchase), used (production), or the signed correction (adjustment). */
  quantity: z.number().int().refine((v) => v !== 0, "Quantity cannot be zero."),
  reference: z.string().trim().max(200).default(""),
});

export const stonePayloadSchema = z.object({
  sizeIds: z.array(z.string()),
  colorIds: z.array(z.string()),
  rows: z.array(z.array(z.number()).length(8)).max(300_000, "The design has too many stones to save."),
  status: statusSchema.optional(),
});

export const settingsSchema = z.object({
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code such as LKR."),
  wastagePercent: z.number().min(0).max(100),
  unit: z.enum(["mm", "cm", "in"]),
  pageSize: z.enum(["A4", "A3", "Letter"]),
  calibration: z.object({ measuredWidthMm: z.number().gt(50).lt(200), measuredHeightMm: z.number().gt(50).lt(200) }),
});
