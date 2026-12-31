"use client";
import { Braces, FileImage, FileSpreadsheet, FileText, Shapes, Table } from "lucide-react";
import { useState } from "react";
import type { LayerFilter } from "@/core/export/model";
import type { PageSizeName } from "@/core/export/pdf";
import { api } from "@/lib/api";
import { exportDesign, type ExportContext, type ExportKind } from "@/lib/exporters";
import { toast } from "@/lib/toast";
import { Field, Select, Toggle } from "./ui";

const FORMATS: Array<{ kind: ExportKind; label: string; hint: string; icon: typeof FileText }> = [
  { kind: "pdf", label: "PDF template", hint: "True-size, tiled, with rulers", icon: FileText },
  { kind: "svg", label: "SVG", hint: "Editable circles in mm", icon: Shapes },
  { kind: "png", label: "PNG preview", hint: "High-resolution image", icon: FileImage },
  { kind: "csv", label: "CSV", hint: "Every stone's coordinates", icon: Table },
  { kind: "xlsx", label: "Excel report", hint: "Quantities, stock, costs", icon: FileSpreadsheet },
  { kind: "json", label: "JSON", hint: "Complete project data", icon: Braces },
];

/** Export controls shared by the wizard, the editor and the production report. */
export function ExportPanel({ projectId, getContext }: { projectId: string; getContext: () => Omit<ExportContext, "layer" | "pngDpi" | "pngBackground"> | null }) {
  const [layerKey, setLayerKey] = useState("all");
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const [pageSize, setPageSize] = useState<PageSizeName | "">("");
  const [landscape, setLandscape] = useState(false);
  const [labels, setLabels] = useState(true);
  const [fill, setFill] = useState(true);
  const [dpi, setDpi] = useState(300);
  const ctx = getContext();
  const layers = ctx
    ? [
        ...ctx.design.colors.filter((c) => ctx.design.stones.some((s) => s.colorId === c.id)).map((c) => ({ key: `color:${c.id}`, label: `Colour: ${c.name}` })),
        ...ctx.design.sizes.filter((z) => ctx.design.stones.some((s) => s.sizeId === z.id)).map((z) => ({ key: `size:${z.id}`, label: `Size: ${z.name}` })),
      ]
    : [];

  async function run(kind: ExportKind) {
    const base = getContext();
    if (!base) return;
    const [k, id] = layerKey.split(":");
    const layer: LayerFilter = k === "all" ? { kind: "all" } : { kind: k as "color" | "size", id };
    setBusy(kind);
    try {
      // Let the button show its busy state before a large export blocks the thread.
      await new Promise((r) => setTimeout(r, 30));
      const name = await exportDesign(kind, { ...base, layer, pngDpi: dpi, pngBackground: true, pdf: { ...base.pdf, ...(pageSize ? { pageSize } : {}), landscape, labels, fill } });
      toast.success(`Exported ${name}`);
      void api(`/api/projects/${projectId}/exports`, { json: { exportType: layer.kind === "all" ? kind : `${kind}:${layer.kind}` } }).catch(() => {});
    } catch (e) {
      toast.error(`Export failed. ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {FORMATS.map((f) => (
          <button key={f.kind} type="button" disabled={!ctx || busy !== null} onClick={() => run(f.kind)}
            className="flex items-start gap-2.5 rounded-lg border border-line bg-surface px-3 py-2.5 text-left transition-colors hover:border-line-strong hover:bg-sunken disabled:opacity-50">
            <f.icon className="mt-0.5 size-4 shrink-0 text-ink-soft" aria-hidden />
            <span>
              <span className="block text-sm font-medium">{busy === f.kind ? "Exporting…" : f.label}</span>
              <span className="block text-xs text-ink-faint">{f.hint}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Layer" hint="For SVG, PNG, CSV, PDF, JSON" className="col-span-2">
          <Select value={layerKey} onChange={(e) => setLayerKey(e.target.value)}>
            <option value="all">Whole design</option>
            {layers.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
          </Select>
        </Field>
        <Field label="PDF paper">
          <Select value={pageSize} onChange={(e) => setPageSize(e.target.value as PageSizeName | "")}>
            <option value="">Default ({ctx?.pdf.pageSize ?? "A4"})</option><option value="A4">A4</option><option value="A3">A3</option><option value="Letter">Letter</option>
          </Select>
        </Field>
        <Field label="PNG resolution">
          <Select value={dpi} onChange={(e) => setDpi(Number(e.target.value))}>
            <option value={150}>150 dpi</option><option value={300}>300 dpi</option><option value={600}>600 dpi</option>
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Toggle label="PDF: landscape pages" checked={landscape} onChange={setLandscape} />
        <Toggle label="PDF: colour codes in stones" checked={labels} onChange={setLabels} />
        <Toggle label="PDF: fill stones with colour" checked={fill} onChange={setFill} />
      </div>
    </div>
  );
}
