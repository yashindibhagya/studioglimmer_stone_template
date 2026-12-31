"use client";
import { ArrowLeftRight } from "lucide-react";
import { useState } from "react";
import type { CanvasConfig, FitMode, Unit } from "@/core/types";
import { fitImageRect, formatLength, fromMm, printableArea, toMm, validateCanvas } from "@/core/units";
import { Button, Card, CardHeader, ErrorNote, Field, NumberInput, Select, Slider, Toggle } from "@/components/ui";
import type { StepProps } from "./types";

const PRESETS: Array<{ label: string; w: number; h: number }> = [
  { label: "20 × 30 cm", w: 200, h: 300 },
  { label: "30 × 40 cm", w: 300, h: 400 },
  { label: "40 × 50 cm", w: 400, h: 500 },
  { label: "A4", w: 210, h: 297 },
  { label: "Phone case 7.5 × 15.5 cm", w: 75, h: 155 },
];

const BACKINGS = [["#111111", "Black"], ["#ffffff", "White"], ["#f3ead9", "Cream"], ["#1c2a4a", "Navy"]];

export function CanvasStep({ config, update, previewUrl }: StepProps) {
  const c = config.canvas;
  const [lock, setLock] = useState(false);
  const set = (patch: Partial<CanvasConfig>) => update({ canvas: { ...c, ...patch } });
  const aspect = config.imageAspect;
  const round = (mm: number) => Math.round(mm * 100) / 100;

  // With the lock on, the printable area keeps the image's proportions.
  const setWidth = (mm: number) => set({ widthMm: round(mm), ...(lock && aspect ? { heightMm: round((mm - 2 * c.marginMm) / aspect + 2 * c.marginMm) } : {}) });
  const setHeight = (mm: number) => set({ heightMm: round(mm), ...(lock && aspect ? { widthMm: round((mm - 2 * c.marginMm) * aspect + 2 * c.marginMm) } : {}) });

  const errors = validateCanvas(c);
  const area = printableArea(c);
  const rect = aspect && errors.length === 0 ? fitImageRect(aspect, c, c.fit, c.imageScale) : null;
  const step = c.unit === "mm" ? 1 : 0.1;

  // Setting the image's own size: shrink it within the printable area, or, when it is asked to be
  // larger than that, grow the canvas around it.
  const full = aspect && errors.length === 0 ? fitImageRect(aspect, c, c.fit, 1) : null;
  const setImageSize = (side: "w" | "h", mm: number) => {
    if (!full || !aspect || !(mm > 0)) return;
    const base = side === "w" ? full.w : full.h;
    if (mm <= base + 0.005) { set({ imageScale: Math.min(1, Math.max(0.05, mm / base)) }); return; }
    const m = 2 * c.marginMm;
    if (c.fit === "stretch") { set(side === "w" ? { widthMm: round(mm + m), imageScale: 1 } : { heightMm: round(mm + m), imageScale: 1 }); return; }
    const w = side === "w" ? mm : mm * aspect, h = side === "w" ? mm / aspect : mm;
    setLock(false);
    set(c.fit === "contain"
      ? { widthMm: round(Math.max(c.widthMm, w + m)), heightMm: round(Math.max(c.heightMm, h + m)), imageScale: 1 }
      : { widthMm: round(w + m), heightMm: round(h + m), imageScale: 1 });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
      <Card>
        <CardHeader title="Physical canvas" description="The real size of the finished artwork. Every stone position is calculated in millimetres from these numbers." />
        <div className="space-y-5 p-4">
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <Button key={p.label} size="sm" onClick={() => { setLock(false); set({ widthMm: p.w, heightMm: p.h }); }}>{p.label}</Button>
            ))}
          </div>
          <div className="grid grid-cols-[1fr_auto_1fr_150px] items-end gap-3">
            <Field label="Width"><NumberInput value={fromMm(c.widthMm, c.unit)} onChange={(v) => setWidth(toMm(v, c.unit))} min={0} step={step} suffix={c.unit} /></Field>
            <Button aria-label="Swap width and height" title="Swap width and height" onClick={() => set({ widthMm: c.heightMm, heightMm: c.widthMm })}><ArrowLeftRight className="size-4" /></Button>
            <Field label="Height"><NumberInput value={fromMm(c.heightMm, c.unit)} onChange={(v) => setHeight(toMm(v, c.unit))} min={0} step={step} suffix={c.unit} /></Field>
            <Field label="Unit">
              <Select value={c.unit} onChange={(e) => set({ unit: e.target.value as Unit })}>
                <option value="mm">Millimetres</option><option value="cm">Centimetres</option><option value="in">Inches</option>
              </Select>
            </Field>
          </div>
          <p className="tabular text-xs text-ink-faint">
            {c.widthMm >= c.heightMm ? "Landscape" : "Portrait"} · aspect ratio {(c.widthMm / c.heightMm).toFixed(3)} · stored as {round(c.widthMm)} × {round(c.heightMm)} mm
          </p>
          <Toggle label="Match the image's proportions" hint={aspect ? "Changing one side adjusts the other so the image fills the printable area." : "Upload an image first."} checked={lock} disabled={!aspect}
            onChange={(v) => { setLock(v); if (v && aspect) set({ heightMm: round((c.widthMm - 2 * c.marginMm) / aspect + 2 * c.marginMm) }); }} />
          <div className="grid grid-cols-2 gap-4 border-t border-line pt-4">
            <Field label="Margin" hint="Empty border kept free of stones."><NumberInput value={fromMm(c.marginMm, c.unit)} onChange={(v) => set({ marginMm: round(toMm(Math.max(0, v), c.unit)) })} min={0} step={step} suffix={c.unit} /></Field>
            <Field label="Image fit" hint={c.fit === "stretch" ? "The image is distorted to fill the area." : "The image keeps its proportions."}>
              <Select value={c.fit} onChange={(e) => set({ fit: e.target.value as FitMode })}>
                <option value="contain">Fit inside (keep proportions)</option>
                <option value="cover">Fill and crop (keep proportions)</option>
                <option value="stretch">Stretch to fill</option>
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Image width" hint={rect ? "The size of the image itself on the canvas." : "Upload an image first."}>
              <NumberInput value={rect ? Math.round(fromMm(rect.w, c.unit) * 100) / 100 : 0} onChange={(v) => setImageSize("w", toMm(v, c.unit))} min={0} step={step} suffix={c.unit} disabled={!rect} />
            </Field>
            <Field label="Image height" hint={c.fit === "stretch" ? "Stretch mode scales both sides together." : "The other side follows, keeping the proportions. A size larger than the printable area enlarges the canvas."}>
              <NumberInput value={rect ? Math.round(fromMm(rect.h, c.unit) * 100) / 100 : 0} onChange={(v) => setImageSize("h", toMm(v, c.unit))} min={0} step={step} suffix={c.unit} disabled={!rect} />
            </Field>
          </div>
          <Slider label="Image size within the printable area" value={c.imageScale} min={0.05} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ imageScale: v })} />
          <div>
            <span className="mb-1.5 block text-xs font-medium text-ink-soft">Backing colour (for previews)</span>
            <div className="flex items-center gap-2">
              {BACKINGS.map(([hex, label]) => (
                <button key={hex} type="button" title={label} aria-label={`${label} backing`} aria-pressed={c.canvasColor === hex} onClick={() => set({ canvasColor: hex })}
                  className={`size-7 rounded-md border ${c.canvasColor === hex ? "border-ink ring-2 ring-ink/20" : "border-line-strong"}`} style={{ background: hex }} />
              ))}
              <input type="color" aria-label="Custom backing colour" value={c.canvasColor} onChange={(e) => set({ canvasColor: e.target.value })} className="h-7 w-9 cursor-pointer rounded border border-line-strong bg-surface p-0.5" />
            </div>
          </div>
          {errors.length > 0 && <ErrorNote>{errors.join(" ")}</ErrorNote>}
        </div>
      </Card>
      <Card>
        <CardHeader title="Layout" description="Drawn to scale." />
        <div className="p-4">
          {errors.length === 0 && (
            <svg viewBox={`${-c.widthMm * 0.04} ${-c.heightMm * 0.04} ${c.widthMm * 1.08} ${c.heightMm * 1.08}`} className="mx-auto max-h-[340px] w-full" role="img" aria-label="Canvas layout">
              <rect width={c.widthMm} height={c.heightMm} fill={c.canvasColor} stroke="#8b877f" strokeWidth={Math.max(c.widthMm, c.heightMm) / 400} />
              {rect && previewUrl && (
                <svg x={Math.max(rect.x, area.x)} y={Math.max(rect.y, area.y)} width={Math.min(rect.w, area.w)} height={Math.min(rect.h, area.h)} viewBox={`${Math.max(0, area.x - rect.x)} ${Math.max(0, area.y - rect.y)} ${Math.min(rect.w, area.w)} ${Math.min(rect.h, area.h)}`} preserveAspectRatio="none">
                  <image href={previewUrl} width={rect.w} height={rect.h} preserveAspectRatio="none" />
                </svg>
              )}
              <rect x={area.x} y={area.y} width={area.w} height={area.h} fill="none" stroke="#a8616d" strokeWidth={Math.max(c.widthMm, c.heightMm) / 300} strokeDasharray={`${Math.max(c.widthMm, c.heightMm) / 60}`} />
            </svg>
          )}
          <dl className="tabular mt-4 space-y-1.5 text-xs">
            {[
              ["Canvas", `${formatLength(c.widthMm, c.unit)} × ${formatLength(c.heightMm, c.unit)}`],
              ["Printable area", errors.length ? "—" : `${formatLength(area.w, c.unit)} × ${formatLength(area.h, c.unit)}`],
              ["Image on canvas", rect ? `${formatLength(Math.min(rect.w, area.w), c.unit)} × ${formatLength(Math.min(rect.h, area.h), c.unit)}` : "—"],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between"><dt className="text-ink-faint">{k}</dt><dd className="font-medium">{v}</dd></div>
            ))}
          </dl>
          <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-faint"><span className="inline-block h-0 w-4 border-t-2 border-dashed border-accent" /> Printable area</p>
        </div>
      </Card>
    </div>
  );
}
