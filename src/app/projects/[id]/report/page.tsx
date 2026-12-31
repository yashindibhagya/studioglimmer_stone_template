"use client";
import { PackageMinus, PenTool } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatMoney, type CostInputs } from "@/core/cost";
import { unpackStones, type ProjectConfig, type StonePayload } from "@/core/project";
import type { Stone } from "@/core/types";
import { DesignPreview } from "@/components/design-preview";
import { ExportPanel } from "@/components/export-panel";
import { ColorTable, ComboTable, SizeTable, StatTiles } from "@/components/stats-tables";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorNote, Field, Modal, Notice, NumberInput, PageHeader, Spinner, StatusBadge, Swatch, td, th, Toggle } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { buildExportContext } from "@/lib/export-context";
import { useInventory, useLibrary, useSettings } from "@/lib/library";
import { toast } from "@/lib/toast";
import type { ProjectDetail } from "@/server/projects";

const n = (v: number) => v.toLocaleString("en");

const COST_FIELDS: Array<{ key: keyof CostInputs; label: string }> = [
  { key: "canvas", label: "Canvas" }, { key: "glue", label: "Glue" }, { key: "otherMaterials", label: "Other materials" },
  { key: "packaging", label: "Packaging" }, { key: "labour", label: "Labour" }, { key: "delivery", label: "Delivery" },
];

export default function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const projectApi = useApi<{ project: ProjectDetail }>(`/api/projects/${id}`);
  const lib = useLibrary();
  const inv = useInventory();
  const { settings } = useSettings();
  // Edits to wastage and costs sit on top of the loaded project until the next load.
  const [edits, setEdits] = useState<ProjectConfig | null>(null);
  const [stones, setStones] = useState<Stone[] | null>(null);
  const [deductOpen, setDeductOpen] = useState(false);
  const [withWastage, setWithWastage] = useState(false);
  const [busy, setBusy] = useState(false);
  const project = projectApi.data?.project ?? null;
  const config = edits ?? project?.config ?? null;

  useEffect(() => {
    api<StonePayload>(`/api/projects/${id}/stones`).then((p) => setStones(unpackStones(p)), (e) => toast.error(e.message));
  }, [id]);

  // Wastage and cost inputs are saved with the project, shortly after typing stops.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const update = useCallback((patch: Partial<ProjectConfig>) => {
    setEdits((prev) => {
      const base = prev ?? project?.config;
      if (!base) return prev;
      const next = { ...base, ...patch };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => api(`/api/projects/${id}`, { method: "PATCH", json: { config: next } }).catch((e) => toast.error(`Not saved. ${e.message}`)), 700);
      return next;
    });
  }, [id, project]);

  const ctx = useMemo(
    () => (project && config && stones && lib.sizes && lib.colors && settings ? buildExportContext({ name: project.name, status: project.status, config, sizes: lib.sizes, colors: lib.colors, stones, inventory: inv.items ?? [], settings }) : null),
    [project, config, stones, lib.sizes, lib.colors, settings, inv.items],
  );

  async function deduct() {
    setBusy(true);
    try {
      const { deducted } = await api<{ deducted: number }>(`/api/projects/${id}/deduct`, { json: { includeWastage: withWastage } });
      toast.success(`${n(deducted)} stones taken from stock.`);
      setDeductOpen(false);
      await inv.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const error = projectApi.error ?? lib.error ?? inv.error;
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!project || !config || !ctx || !settings) return <Spinner label="Building report…" />;

  const { stats, requirements, cost } = ctx.report;
  const money = (v: number) => formatMoney(v, settings.currency);
  const costs = config.costs;
  const setCost = (patch: Partial<CostInputs>) => update({ costs: { ...costs, ...patch } });

  return (
    <>
      <PageHeader
        title={project.name}
        description={`Production report · ${config.canvas.widthMm} × ${config.canvas.heightMm} mm`}
        actions={<><StatusBadge status={project.status} /><Link href={`/projects/${id}/editor`} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3.5 text-sm font-medium hover:bg-sunken"><PenTool className="size-4" /> Open in editor</Link></>}
      />
      {stats.total === 0 ? (
        <EmptyState title="This design has no stones yet" action={<Link href={`/projects/${id}/setup`} className="text-sm font-medium underline">Go to setup</Link>}>Generate the design or add stones in the editor, then come back for quantities and costs.</EmptyState>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
            <Card className="flex items-center justify-center self-start p-3"><DesignPreview stones={stones!} colors={lib.colors!} canvas={config.canvas} maxHeight={260} /></Card>
            <div className="space-y-4">
              <StatTiles stats={stats} />
              <div className="flex flex-wrap items-end gap-4">
                <Field label="Wastage allowance" className="w-36"><NumberInput value={config.wastagePercent} min={0} max={100} step={1} suffix="%" onChange={(v) => update({ wastagePercent: Math.max(0, Math.min(100, v)) })} /></Field>
                <p className="pb-2 text-xs text-ink-faint">Purchase quantity = stones × (1 + wastage ÷ 100), rounded up for each colour and size.</p>
              </div>
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Card className="overflow-x-auto"><CardHeader title="By colour" /><ColorTable stats={stats} /></Card>
            <Card className="overflow-x-auto"><CardHeader title="By size" /><SizeTable stats={stats} /></Card>
          </div>
          <Card className="overflow-x-auto"><CardHeader title="By colour and size" /><ComboTable stats={stats} /></Card>

          <Card className="overflow-x-auto">
            <CardHeader
              title="Stock check"
              description="Compared with your inventory. Nothing is taken from stock until you choose to."
              action={<Button size="sm" onClick={() => setDeductOpen(true)}><PackageMinus className="size-3.5" /> Use stock for production</Button>}
            />
            <table className="w-full">
              <thead><tr className="border-b border-line"><th className={th}>Stone</th><th className={`${th} text-right`}>Required</th><th className={`${th} text-right`}>Available</th><th className={`${th} text-right`}>Shortage</th><th className={`${th} text-right`}>Buy (with wastage)</th><th className={`${th} text-right`}>Packs</th><th className={`${th} text-right`}>Est. cost</th></tr></thead>
              <tbody>
                {requirements.rows.map((r) => (
                  <tr key={`${r.colorId}|${r.sizeId}`} className="border-b border-line">
                    <td className={td}>
                      <span className="flex items-center gap-2"><Swatch hex={r.hex} />{r.colorName} {r.sizeName}{!r.inventoryId && <Badge>Not in inventory</Badge>}</span>
                    </td>
                    <td className={`${td} tabular text-right`}>{n(r.count)}</td>
                    <td className={`${td} tabular text-right`}>{n(r.available)}</td>
                    <td className={`${td} tabular text-right font-medium ${r.shortage ? "text-bad" : "text-good"}`}>{n(r.shortage)}</td>
                    <td className={`${td} tabular text-right`}>{n(r.additional)}</td>
                    <td className={`${td} tabular text-right text-ink-soft`}>{r.packs ? `${n(r.packs)} × ${n(r.buyQuantity / r.packs)}` : "—"}</td>
                    <td className={`${td} tabular text-right`}>{r.unitCost > 0 ? money(r.purchaseCost) : <span className="text-ink-faint">No unit cost</span>}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className={td}>Total</td>
                  <td className={`${td} tabular text-right`}>{n(stats.total)}</td>
                  <td className={td} />
                  <td className={`${td} tabular text-right`}>{n(requirements.totalShortage)}</td>
                  <td className={`${td} tabular text-right`}>{n(requirements.totalAdditional)}</td>
                  <td className={td} />
                  <td className={`${td} tabular text-right`}>{money(requirements.totalPurchaseCost)}</td>
                </tr>
              </tbody>
            </table>
            {requirements.missingCosts && (
              <div className="border-t border-line p-3">
                <Notice tone="info" action={<Link href="/inventory" className="text-xs font-medium underline">Open inventory</Link>}>Some stones have no unit cost in inventory, so stone costs below are incomplete.</Notice>
              </div>
            )}
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="Production costs" description={`Enter your own figures, in ${settings.currency}. Stone costs come from inventory unit costs.`} />
              <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3">
                {COST_FIELDS.map((f) => (
                  <Field key={f.key} label={f.label}><NumberInput value={costs[f.key] as number} min={0} step={1} onChange={(v) => setCost({ [f.key]: Math.max(0, v) })} /></Field>
                ))}
                <Field label="Mark-up"><NumberInput value={costs.markupPercent} min={0} step={1} suffix="%" onChange={(v) => setCost({ markupPercent: Math.max(0, v) })} /></Field>
                <Field label="Your selling price" hint="Leave at 0 to use the suggestion." className="col-span-2">
                  <NumberInput value={costs.sellingPrice ?? 0} min={0} step={1} onChange={(v) => setCost({ sellingPrice: v > 0 ? v : null })} />
                </Field>
              </div>
            </Card>
            <Card>
              <CardHeader title="Cost summary" />
              <dl className="tabular divide-y divide-line text-sm">
                {[
                  ["Stones", money(cost.stoneCost)], ["Stone wastage", money(cost.wastageCost)], ["Total material cost", money(cost.materialCost)],
                  ["Estimated production cost", money(cost.productionCost)], ["Cost per stone", money(cost.costPerStone)], ["Cost per canvas", money(cost.costPerCanvas)],
                  ["Suggested selling price", money(cost.suggestedPrice)], [costs.sellingPrice ? "Profit at your price" : "Profit", money(cost.profit)], ["Profit margin", `${cost.marginPercent.toFixed(1)}%`],
                ].map(([k, v], i) => (
                  <div key={k} className={`flex justify-between px-4 py-2 ${i === 3 || i === 7 ? "font-semibold" : ""}`}><dt className={i === 3 || i === 7 ? "" : "text-ink-soft"}>{k}</dt><dd>{v}</dd></div>
                ))}
              </dl>
            </Card>
          </div>

          <Card>
            <CardHeader title="Export" description="The Excel report contains every table on this page." />
            <div className="p-4"><ExportPanel projectId={id} getContext={() => ctx} /></div>
          </Card>
        </div>
      )}

      <Modal open={deductOpen} onClose={() => setDeductOpen(false)} title="Use stock for production?"
        footer={<><Button onClick={() => setDeductOpen(false)}>Cancel</Button><Button variant="primary" busy={busy} onClick={deduct}>Take from stock</Button></>}>
        <div className="space-y-3 text-sm text-ink-soft">
          <p>This takes the stones for “{project.name}” out of your inventory and records it in the stock history. Do this once, when you actually start making the piece.</p>
          <Toggle label={`Also take the ${config.wastagePercent}% wastage allowance`} hint={`Without it ${n(stats.total)} stones are taken; with it ${n(stats.purchaseTotal)}.`} checked={withWastage} onChange={setWithWastage} />
          {requirements.totalShortage > 0 && <Notice>Stock is short by {n(requirements.totalShortage)} stones, so this will be refused until the missing stock is added.</Notice>}
        </div>
      </Modal>
    </>
  );
}
