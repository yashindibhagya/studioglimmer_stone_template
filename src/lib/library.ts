"use client";
import { useMemo } from "react";
import type { InventoryRow } from "@/core/inventory";
import type { UserSettings } from "@/core/project";
import type { StoneColorDef, StoneSizeDef } from "@/core/types";
import { useApi } from "./api";

export interface SizeRecord extends StoneSizeDef {
  enabled: boolean;
  isDefault: boolean;
  isCustom: boolean;
}
export interface ColorRecord extends StoneColorDef {
  enabled: boolean;
}

/** The user's stone sizes and colours. */
export function useLibrary() {
  const sizes = useApi<{ items: SizeRecord[] }>("/api/sizes");
  const colors = useApi<{ items: ColorRecord[] }>("/api/colors");
  return {
    sizes: sizes.data?.items ?? null,
    colors: colors.data?.items ?? null,
    loading: sizes.loading || colors.loading,
    error: sizes.error ?? colors.error,
    reload: async () => {
      await Promise.all([sizes.reload(), colors.reload()]);
    },
  };
}

export function useSettings() {
  const s = useApi<{ settings: UserSettings }>("/api/settings");
  return { settings: s.data?.settings ?? null, reload: s.reload, error: s.error };
}

export interface InventoryRecord extends InventoryRow {
  size: SizeRecord;
  color: ColorRecord;
  updatedAt: string;
}
export interface TransactionRecord {
  id: string;
  type: "PURCHASE" | "PRODUCTION" | "ADJUSTMENT";
  quantity: number;
  reference: string;
  createdAt: string;
  inventory: InventoryRecord;
}

export function useInventory() {
  const inv = useApi<{ items: InventoryRecord[]; transactions: TransactionRecord[] }>("/api/inventory");
  const rows = useMemo<InventoryRow[]>(() => inv.data?.items ?? [], [inv.data]);
  return { items: inv.data?.items ?? null, transactions: inv.data?.transactions ?? [], rows, loading: inv.loading, error: inv.error, reload: inv.reload };
}
