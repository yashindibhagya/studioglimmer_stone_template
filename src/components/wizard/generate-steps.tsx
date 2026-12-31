"use client";
import { BarChart3, PenTool, Sparkles } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import type { PlacementDiagnostics } from "@/core/placement/engine";
import type { UserSettings } from "@/core/project";
import type { Stone } from "@/core/types";
import { formatLength } from "@/core/units";
import { DesignPreview } from "@/components/design-preview";
import { ExportPanel } from "@/components/export-panel";
import { ColorTable, ComboTable, SizeTable, StatTiles } from "@/components/stats-tables";
import { Button, Card, CardHeader, ErrorNote, Field, Notice, NumberInput } from "@/components/ui";
import { buildExportContext } from "@/lib/export-context";
import type { InventoryRecord } from "@/lib/library";
import type { StepProps } from "./types";

const MODE_LABEL = { mixed: "Mixed sizes", portrait: "Portrait", honeycomb: "Honeycomb", grid: "Uniform grid", detail: "Detail", outline: "Outline", manual: "Manual" } as const;
const linkButton = "inline-flex h-9 items-center gap-1.5 rounded-md border px-3.5 text-sm font-medium";

export interface GenerationState {
  running: boolean;
  stage: string;
  fraction: number;
  error: string | null;
  warnings: string[];
  diagnostics: PlacementDiagnostics | null;
  seconds: number | null;
}

export function GenerateStep({
  config, sizes, colors, stones, stale, gen, onGenerate,
}: StepProps & { stones: Stone[] | null; stale: boolean; gen: GenerationState; onGenerate: () => void }) {
  const c = config.canvas;
  const selectedSizes = sizes.filter((s) => config.sizeIds.includes(s.id));
  const selectedColors = colors.filter((x) => config.colorIds.includes(x.id));
  const active = stones?.filter((s) => s.active).length ?? 0;
  const summary: Array<[string, string]> = [
    ["Canvas", `${formatLength(c.widthMm, c.unit)} × ${formatLength(c.heightMm, c.unit)}, ${formatLength(c.marginMm, c.unit)} margin`],
    ["Stone sizes", selectedSizes.map((s) => `${s.name} (${s.diameterMm} mm)`).join(", ") || "None selected"],
    ["Colours", `${selectedColors.length} selected, at most ${config.placement.maxColors} used`],
    ["Placement", `${MODE_LABEL[config.placement.mode]}${config.placement.mode === "mixed" ? `, ${config.placement.sizeMode} sizing` : ""}, ${Math.round(config.placement.density * 100)}% density`],
    ["Clearance", config.placement.clearance.mode === "library" ? "From the Stone Library" : `${config.placement.clearance.mm} mm between all stones`],
  ];
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
      <Card>
        <CardHeader title="Ready to generate" description="The engine places each stone individually, checks spacing and boundaries, then counts what you need." />
        <div className="space-y-4 p-4">
          <dl className="space-y-2 text-sm">
            {summary.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[110px_1fr] gap-3"><dt className="text-ink-faint">{k}</dt><dd>{v}</dd></div>
            ))}
          </dl>
          {stale && active > 0 && <Notice>Settings changed since this design was generated. Generate again to recalculate stone positions and quantities.</Notice>}
          {gen.error && <ErrorNote>{gen.error}</ErrorNote>}
          {gen.running ? (
            <div role="status" aria-live="polite">
              <div className="mb-1.5 flex justify-between text-xs text-ink-soft"><span>{gen.stage}…</span><span className="tabular">{Math.round(gen.fraction * 100)}%</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full bg-ink transition-[width] duration-200" style={{ width: `${gen.fraction * 100}%` }} /></div>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <Button variant="primary" onClick={onGenerate}><Sparkles className="size-4" /> {active > 0 ? "Generate again" : "Generate design"}</Button>
              {active > 0 && <span className="text-xs text-ink-faint">Replaces the current {active.toLocaleString("en")} stones, including manual edits.</span>}
            </div>
          )}
          {gen.warnings.map((w) => <Notice key={w}>{w}</Notice>)}
          {gen.diagnostics && !gen.running && (
            <p className="tabular text-xs text-ink-faint">
              {gen.diagnostics.candidates === 0 ? <>Last run: {active.toLocaleString("en")} stones in {gen.seconds?.toFixed(1)} s.</> : <>
              Last run: {active.toLocaleString("en")} stones from {gen.diagnostics.candidates.toLocaleString("en")} candidate positions in {gen.seconds?.toFixed(1)} s.
              Rejected {gen.diagnostics.rejectedCollision.toLocaleString("en")} for spacing, {gen.diagnostics.rejectedCoverage.toLocaleString("en")} off the artwork,{" "}
              {gen.diagnostics.rejectedSpace.toLocaleString("en")} too large for their spot; removed {gen.diagnostics.removedIsolated.toLocaleString("en")} isolated.
              {gen.diagnostics.lineStones > 0 && ` ${gen.diagnostics.lineStones.toLocaleString("en")} stones follow thin lines.`}</>}
            </p>
          )}
        </div>
      </Card>
      <Card>
        <CardHeader title="Result" description={active > 0 ? `${active.toLocaleString("en")} stones` : "Nothing generated yet"} />
        <div className="flex min-h-64 items-center justify-center p-4">
          {stones && active > 0 ? <DesignPreview stones={stones} colors={colors} canvas={c} maxHeight={440} /> : <p className="text-sm text-ink-faint">The design preview appears here.</p>}
        </div>
      </Card>
    </div>
  );
}

export function ReviewStep({
  project, config, update, sizes, colors, stones, stale, inventory, settings, onRegenerate,
}: StepProps & { stones: Stone[] | null; stale: boolean; inventory: InventoryRecord[]; settings: UserSettings; onRegenerate: () => void }) {
  const ctx = useMemo(
    () => (stones ? buildExportContext({ name: project.name, status: project.status, config, sizes, colors, stones, inventory, settings }) : null),
    [stones, project.name, project.status, config, sizes, colors, inventory, settings],
  );
  if (!stones || !ctx || (stones.length === 0 && config.placement.mode !== "manual")) {
    return <Notice action={<Button size="sm" onClick={onRegenerate}>Go to Generate</Button>}>There is no design to review yet. Generate it first.</Notice>;
  }
  if (stale) {
    return <Notice action={<Button size="sm" variant="primary" onClick={onRegenerate}>Recalculate</Button>}>The canvas or placement settings changed after this design was generated, so the stones and quantities are out of date.</Notice>;
  }
  const { stats } = ctx.report;
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,420px)_1fr]">
        <Card className="self-start">
          <div className="flex items-center justify-center p-4"><DesignPreview stones={stones} colors={colors} canvas={config.canvas} maxHeight={480} /></div>
          <div className="flex gap-2 border-t border-line p-3">
            <Link href={`/projects/${project.id}/editor`} className={`${linkButton} border-ink bg-ink text-white hover:bg-black`}><PenTool className="size-4" /> Open in editor</Link>
            <Link href={`/projects/${project.id}/report`} className={`${linkButton} border-line-strong bg-surface hover:bg-sunken`}><BarChart3 className="size-4" /> Production report</Link>
          </div>
        </Card>
        <div className="space-y-5">
          <StatTiles stats={stats} />
          <div className="max-w-44">
            <Field label="Wastage allowance"><NumberInput value={config.wastagePercent} min={0} max={100} step={1} suffix="%" onChange={(v) => update({ wastagePercent: Math.max(0, Math.min(100, v)) })} /></Field>
          </div>
          <div className="grid gap-5 2xl:grid-cols-2">
            <Card className="overflow-x-auto"><CardHeader title="By colour" /><ColorTable stats={stats} /></Card>
            <Card className="overflow-x-auto"><CardHeader title="By size" /><SizeTable stats={stats} /></Card>
          </div>
        </div>
      </div>
      <Card><CardHeader title="By colour and size" description="What to buy for this design, with wastage added to each line." /><ComboTable stats={stats} /></Card>
      <Card>
        <CardHeader title="Export" description="Files are built from the stone records shown above, so every format agrees." />
        <div className="p-4"><ExportPanel projectId={project.id} getContext={() => ctx} /></div>
      </Card>
    </div>
  );
}
