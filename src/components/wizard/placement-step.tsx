"use client";
import clsx from "clsx";
import { useMemo } from "react";
import { suggestSizeRules } from "@/core/placement/engine";
import type { PlacementMode, PlacementSettings, SizeMode, SizeRule } from "@/core/types";
import { Button, Card, CardHeader, Field, Notice, NumberInput, Select, Slider, td, th, Toggle } from "@/components/ui";
import type { StepProps } from "./types";

const MODES: Array<{ id: PlacementMode; label: string; text: string }> = [
  { id: "mixed", label: "Mixed sizes", text: "Follows the picture exactly: rows of stones trace each shape, every stone in its own colour. Best for logos and artwork." },
  { id: "portrait", label: "Portrait", text: "Shading made from stone density: bright areas are packed with stones, shadows stay bare. Best for photos and faces in one stone colour." },
  { id: "honeycomb", label: "Honeycomb", text: "One size in offset rows. The densest even fill." },
  { id: "grid", label: "Uniform grid", text: "One size in straight rows and columns." },
  { id: "detail", label: "Detail", text: "Small stones trace every edge, a second size fills the rest." },
  { id: "outline", label: "Outline", text: "Stones along the edges only. Good for line art and lettering." },
  { id: "manual", label: "Manual", text: "Start with an empty canvas and place every stone yourself." },
];

const SIZE_MODES: Array<{ id: SizeMode; label: string; text: string }> = [
  { id: "hybrid", label: "Hybrid", text: "The engine suggests rules; you can adjust them and edit the result." },
  { id: "auto", label: "Automatic", text: "The engine chooses sizes from image detail and available space." },
  { id: "manual", label: "Manual", text: "You decide where each size may be used." },
];

export function PlacementStep({ config, update, sizes }: StepProps) {
  const p = config.placement;
  const set = (patch: Partial<PlacementSettings>) => update({ placement: { ...p, ...patch } });
  const selected = useMemo(() => sizes.filter((s) => config.sizeIds.includes(s.id)).sort((a, b) => a.diameterMm - b.diameterMm), [sizes, config.sizeIds]);
  const suggested = useMemo(() => suggestSizeRules(selected), [selected]);
  const rules: SizeRule[] = suggested.map((s) => p.sizeRules.find((r) => r.sizeId === s.sizeId) ?? s);
  const setRule = (sizeId: string, patch: Partial<SizeRule>) => set({ sizeRules: rules.map((r) => (r.sizeId === sizeId ? { ...r, ...patch } : r)) });
  const single = p.mode === "grid" || p.mode === "honeycomb" || p.mode === "detail";
  const usesOutline = p.mode === "outline" || p.mode === "detail";
  const sizeOptions = selected.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.diameterMm} mm)</option>);
  const fallbackPrimary = selected[Math.floor((selected.length - 1) / 2)]?.id ?? "";

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        <Card>
          <CardHeader title="Placement mode" />
          <div className="grid gap-2 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {MODES.map((m) => (
              <button key={m.id} type="button" aria-pressed={p.mode === m.id} onClick={() => set({ mode: m.id })}
                className={clsx("rounded-lg border px-3 py-2.5 text-left transition-colors", p.mode === m.id ? "border-ink bg-sunken" : "border-line hover:border-line-strong")}>
                <span className="block text-sm font-medium">{m.label}</span>
                <span className="mt-0.5 block text-xs text-ink-faint">{m.text}</span>
              </button>
            ))}
          </div>
        </Card>

        {p.mode === "mixed" && (
          <Card>
            <CardHeader title="How stone sizes are chosen" />
            <div className="space-y-4 p-4">
              {selected.length < 2 && <Notice>Mixed placement works best with two or more sizes. Go back to step 3 to select more.</Notice>}
              <div className="grid gap-2 sm:grid-cols-3">
                {SIZE_MODES.map((m) => (
                  <button key={m.id} type="button" aria-pressed={p.sizeMode === m.id} onClick={() => set({ sizeMode: m.id })}
                    className={clsx("rounded-lg border px-3 py-2.5 text-left transition-colors", p.sizeMode === m.id ? "border-ink bg-sunken" : "border-line hover:border-line-strong")}>
                    <span className="block text-sm font-medium">{m.label}{m.id === "hybrid" && <span className="ml-1.5 text-xs font-normal text-ink-faint">Recommended</span>}</span>
                    <span className="mt-0.5 block text-xs text-ink-faint">{m.text}</span>
                  </button>
                ))}
              </div>
              {p.sizeMode !== "auto" && (
                <div className="overflow-hidden rounded-md border border-line">
                  <table className="w-full">
                    <thead><tr className="border-b border-line bg-sunken"><th className={th}>Size</th><th className={th}>Use</th><th className={th}>Needs open space of</th><th className={th}>Trace edges</th></tr></thead>
                    <tbody>
                      {rules.map((r) => {
                        const s = selected.find((x) => x.id === r.sizeId)!;
                        return (
                          <tr key={r.sizeId} className="border-b border-line last:border-0">
                            <td className={`${td} font-medium`}>{s.name} <span className="font-normal text-ink-faint">· {s.diameterMm} mm</span></td>
                            <td className={td}><input type="checkbox" aria-label={`Use ${s.name}`} checked={r.enabled} onChange={(e) => setRule(r.sizeId, { enabled: e.target.checked })} /></td>
                            <td className={td}><NumberInput className="w-28" value={r.minSpaceMm} min={0} max={50} step={0.1} suffix="mm" onChange={(v) => setRule(r.sizeId, { minSpaceMm: Math.max(0, v) })} /></td>
                            <td className={td}><input type="checkbox" aria-label={`Trace edges with ${s.name}`} checked={r.useForEdges} onChange={(e) => setRule(r.sizeId, { useForEdges: e.target.checked })} /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <div className="flex items-center justify-between gap-3 border-t border-line bg-sunken px-3 py-2">
                    <p className="text-xs text-ink-faint">“Open space” is the distance from a stone’s centre to the nearest edge in the image. 0 means the size may go anywhere.</p>
                    <Button size="sm" onClick={() => set({ sizeRules: [] })}>Use suggestions</Button>
                  </div>
                </div>
              )}
              <Toggle label="Small stones along edges" hint="The first row inside every shape uses the smallest stone, which keeps edges crisp. Larger stones follow further in." checked={p.outlineFirst} onChange={(v) => set({ outlineFirst: v })} />
            </div>
          </Card>
        )}

        {p.mode === "portrait" && (
          <Card>
            <CardHeader title="Light and shadow" description="Stones are placed closer together where the picture is brighter. Every selected size is used: the smallest draws the detail, larger ones go in broad bright areas." />
            <div className="space-y-4 p-4">
              <Slider label="Tone balance" value={p.portraitBalance} min={0.1} max={0.9} step={0.05} format={(v) => (v === 0.5 ? "Neutral" : v > 0.5 ? "More stones" : "Fewer stones")} onChange={(v) => set({ portraitBalance: v })} />
              <Slider label="Leave empty below" value={p.portraitShadows} min={0.02} max={0.4} step={0.01} format={(v) => `${Math.round(v * 100)}% brightness`} onChange={(v) => set({ portraitShadows: v })} />
              <p className="-mt-2 text-xs text-ink-faint">Parts of the picture darker than this get no stones, so the backing shows through.</p>
              <Slider label="Detail" value={p.detailSensitivity} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ detailSensitivity: v })} />
              <p className="-mt-2 text-xs text-ink-faint">Sharpens small features such as eyes, lips and strands of hair.</p>
              <Toggle label="Stones on the dark areas" hint="For a light backing with dark stones. Off, stones show the bright parts of the picture, which suits a dark backing." checked={p.portraitInvert} onChange={(v) => set({ portraitInvert: v })} />
              <Notice tone="info">Detail depends on how many stones fit. A face needs to be roughly 60 stones wide to be recognisable, so use a small stone size, a large canvas, and crop the image close to the subject.</Notice>
            </div>
          </Card>
        )}

        {(single || usesOutline) && (
          <Card>
            <CardHeader title="Stone sizes" />
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              {single && (
                <Field label={p.mode === "detail" ? "Fill size" : "Stone size"}>
                  <Select value={p.primarySizeId && selected.some((s) => s.id === p.primarySizeId) ? p.primarySizeId : fallbackPrimary} onChange={(e) => set({ primarySizeId: e.target.value })}>{sizeOptions}</Select>
                </Field>
              )}
              {usesOutline && (
                <Field label="Outline size">
                  <Select value={p.outlineSizeId && selected.some((s) => s.id === p.outlineSizeId) ? p.outlineSizeId : (selected[0]?.id ?? "")} onChange={(e) => set({ outlineSizeId: e.target.value })}>{sizeOptions}</Select>
                </Field>
              )}
            </div>
          </Card>
        )}
        {p.mode === "manual" && <Notice tone="info">Manual mode creates an empty design. After generating, open the editor and add stones with the Add tool; spacing rules still apply.</Notice>}
      </div>

      <Card className="self-start">
        <CardHeader title="Spacing and quality" />
        <div className="space-y-4 p-4">
          <Slider label="Density" value={p.density} min={0.3} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ density: v })} />
          <Field label="Clearance between stones" hint={p.clearance.mode === "library" ? "Each size uses the clearance set in the Stone Library." : "Edge-to-edge gap used for every pair of stones."}>
            <Select value={p.clearance.mode} onChange={(e) => set({ clearance: e.target.value === "fixed" ? { mode: "fixed", mm: 0.2 } : { mode: "library" } })}>
              <option value="library">From the Stone Library</option><option value="fixed">One value for all stones</option>
            </Select>
          </Field>
          {p.clearance.mode === "fixed" && (
            <NumberInput value={p.clearance.mm} min={p.allowOverlap ? -1 : 0} max={10} step={0.05} suffix="mm" aria-label="Clearance in millimetres"
              onChange={(v) => set({ clearance: { mode: "fixed", mm: p.allowOverlap ? Math.max(-1, v) : Math.max(0, v) } })} />
          )}
          <Toggle label="Allow stones to overlap" hint="Off by default. When on, a negative clearance lets stones overlap by that amount." checked={p.allowOverlap}
            onChange={(v) => set({ allowOverlap: v, ...(p.clearance.mode === "fixed" && !v ? { clearance: { mode: "fixed", mm: Math.max(0, p.clearance.mm) } } : {}) })} />
          {p.mode !== "portrait" && <div className="space-y-4 border-t border-line pt-4">
            {p.mode !== "mixed" && <Slider label="Detail sensitivity" value={p.detailSensitivity} min={0} max={1} step={0.05} format={(v) => (v === 0 ? "Colour borders only" : `${Math.round(v * 100)}%`)} onChange={(v) => set({ detailSensitivity: v })} />}
            <Slider label="Edge smoothness" value={p.edgeSmoothing} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ edgeSmoothing: v })} />
            {p.mode !== "mixed" && <Slider label="Minimum coverage" value={p.coverageThreshold} min={0.1} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ coverageThreshold: v })} />}
            {p.mode !== "mixed" && <p className="-mt-2 text-xs text-ink-faint">How much of a stone must sit on the artwork for it to be placed.</p>}
            {(p.mode === "mixed" || p.mode === "detail" || p.mode === "outline") && (
              <Toggle label="Follow thin lines and lettering" hint="Strokes too narrow to fill get a single row of stones along their centre, in the stroke’s own colour. Keeps text and line art readable." checked={p.followLines} onChange={(v) => set({ followLines: v })} />
            )}
            <Toggle label="Remove isolated stones" hint="Drops stray single stones that are not part of the picture." checked={p.removeIsolated} onChange={(v) => set({ removeIsolated: v })} />
          </div>}
        </div>
      </Card>
    </div>
  );
}
