"use client";
import clsx from "clsx";
import { CircleDot, Copy, Eraser, Eye, EyeOff, Hand, MousePointer2, Move, PaintBucket, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { DesignStats } from "@/core/stats";
import { stoneLabel, type Stone } from "@/core/types";
import { Button, Field, NumberInput, Select, Slider, Swatch, Toggle } from "@/components/ui";
import type { EditorOps } from "@/lib/editor-ops";
import { useEditor, type LayerVisibility, type Tool } from "@/lib/editor-store";
import type { ColorRecord, SizeRecord } from "@/lib/library";
import { toast } from "@/lib/toast";

const TOOLS: Array<{ id: Tool; label: string; key: string; icon: typeof Move; hint: string }> = [
  { id: "select", label: "Select", key: "V", icon: MousePointer2, hint: "Click a stone, Shift-click to add, drag to box-select." },
  { id: "move", label: "Move", key: "M", icon: Move, hint: "Drag stones. Arrow keys nudge by 0.1 mm (Shift: 1 mm)." },
  { id: "add", label: "Add stone", key: "A", icon: Plus, hint: "Click to place a stone with the size and colour below." },
  { id: "delete", label: "Delete", key: "D", icon: Eraser, hint: "Click a stone to delete it." },
  { id: "paint", label: "Colour", key: "C", icon: PaintBucket, hint: "Click a stone to give it the colour below." },
  { id: "resize", label: "Size", key: "S", icon: CircleDot, hint: "Click a stone to give it the size below." },
  { id: "pan", label: "Pan", key: "H", icon: Hand, hint: "Drag to move around. Or hold Space with any tool." },
];

const LAYERS: Array<{ id: keyof LayerVisibility; label: string }> = [
  { id: "stones", label: "Stones" },
  { id: "reference", label: "Reference image" },
  { id: "outline", label: "Image outline" },
  { id: "grid", label: "Measurement grid" },
  { id: "rulers", label: "Rulers" },
  { id: "issues", label: "Spacing warnings" },
];

const heading = "px-3 pb-1.5 pt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-faint";

function EyeButton({ hidden, onClick, label }: { hidden: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={!hidden} aria-label={`${hidden ? "Show" : "Hide"} ${label}`} className="rounded p-0.5 text-ink-faint hover:bg-sunken hover:text-ink">
      {hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
    </button>
  );
}

export function LeftPanel({ stats, hasReference }: { stats: DesignStats; hasReference: boolean }) {
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const layers = useEditor((s) => s.layers);
  const toggleLayer = useEditor((s) => s.toggleLayer);
  const opacity = useEditor((s) => s.referenceOpacity);
  const setOpacity = useEditor((s) => s.setReferenceOpacity);
  const hiddenColors = useEditor((s) => s.hiddenColors);
  const hiddenSizes = useEditor((s) => s.hiddenSizes);
  const toggleHidden = useEditor((s) => s.toggleHidden);
  return (
    <aside className="flex w-52 shrink-0 flex-col overflow-y-auto border-r border-line bg-surface" aria-label="Tools and layers">
      <h2 className={heading}>Tools</h2>
      <div className="grid grid-cols-2 gap-1 px-2">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" title={`${t.hint} (${t.key})`} aria-pressed={tool === t.id} onClick={() => setTool(t.id)}
            className={clsx("flex h-8 items-center gap-1.5 rounded-md px-2 text-xs transition-colors", tool === t.id ? "bg-ink font-medium text-white" : "text-ink-soft hover:bg-sunken hover:text-ink")}>
            <t.icon className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{t.label}</span>
          </button>
        ))}
      </div>
      <p className="px-3 pt-2 text-[11px] leading-snug text-ink-faint">{TOOLS.find((t) => t.id === tool)?.hint}</p>

      <h2 className={heading}>Layers</h2>
      <ul className="px-2">
        {LAYERS.map((l) => {
          const unavailable = (l.id === "reference" || l.id === "outline") && !hasReference;
          return (
            <li key={l.id} className={clsx("flex h-7 items-center justify-between rounded px-1 text-xs", unavailable && "opacity-40")}>
              <span>{l.label}</span>
              <EyeButton hidden={!layers[l.id]} onClick={() => !unavailable && toggleLayer(l.id)} label={l.label} />
            </li>
          );
        })}
      </ul>
      {layers.reference && hasReference && (
        <div className="px-3 pt-1"><Slider label="Reference opacity" value={opacity} min={0.1} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={setOpacity} /></div>
      )}

      <h2 className={heading}>Colours</h2>
      <ul className="px-2">
        {stats.byColor.map((c) => (
          <li key={c.id} className={clsx("flex h-7 items-center gap-2 rounded px-1 text-xs", hiddenColors.has(c.id) && "text-ink-faint")}>
            <Swatch hex={c.hex} size={12} />
            <span className="min-w-0 flex-1 truncate">{c.name}</span>
            <span className="tabular text-ink-faint">{c.count.toLocaleString("en")}</span>
            <EyeButton hidden={hiddenColors.has(c.id)} onClick={() => toggleHidden("color", c.id)} label={c.name} />
          </li>
        ))}
        {stats.byColor.length === 0 && <li className="px-1 text-xs text-ink-faint">No stones yet.</li>}
      </ul>

      <h2 className={heading}>Sizes</h2>
      <ul className="px-2 pb-3">
        {stats.bySize.map((z) => (
          <li key={z.id} className={clsx("flex h-7 items-center gap-2 rounded px-1 text-xs", hiddenSizes.has(z.id) && "text-ink-faint")}>
            <span className="min-w-0 flex-1 truncate">{z.name} <span className="text-ink-faint">· {z.diameterMm} mm</span></span>
            <span className="tabular text-ink-faint">{z.count.toLocaleString("en")}</span>
            <EyeButton hidden={hiddenSizes.has(z.id)} onClick={() => toggleHidden("size", z.id)} label={z.name} />
          </li>
        ))}
      </ul>
    </aside>
  );
}

export function RightPanel({
  ops, sizes, colors, stats, issues,
}: { ops: EditorOps; sizes: SizeRecord[]; colors: ColorRecord[]; stats: DesignStats; issues: { tooClose: ReadonlySet<number>; outOfBounds: ReadonlySet<number> } }) {
  const stones = useEditor((s) => s.stones);
  const selection = useEditor((s) => s.selection);
  const brush = useEditor((s) => s.brush);
  const setBrush = useEditor((s) => s.setBrush);
  const enforce = useEditor((s) => s.enforceRules);
  const setEnforce = useEditor((s) => s.setEnforceRules);
  const setSelection = useEditor((s) => s.setSelection);
  const [fromColor, setFromColor] = useState("");
  const [toColor, setToColor] = useState("");
  const [fromSize, setFromSize] = useState("");
  const [toSize, setToSize] = useState("");

  const selected: Stone[] = selection.size ? stones.filter((s) => s.active && selection.has(s.id)) : [];
  const one = selected.length === 1 ? selected[0] : null;
  const sizeById = new Map(sizes.map((s) => [s.id, s]));
  const colorById = new Map(colors.map((c) => [c.id, c]));
  const usable = (list: Array<SizeRecord | ColorRecord>, extra: string[]) => list.filter((x) => x.enabled || extra.includes(x.id));
  const sizeOptions = usable(sizes, [...selected.map((s) => s.sizeId), brush.sizeId]) as SizeRecord[];
  const colorOptions = usable(colors, [...selected.map((s) => s.colorId), brush.colorId]) as ColorRecord[];
  const common = <K extends "sizeId" | "colorId">(k: K) => (selected.length && selected.every((s) => s[k] === selected[0][k]) ? selected[0][k] : "");

  function replaceColor() {
    const from = fromColor || stats.byColor[0]?.id;
    if (!from || !toColor || from === toColor) return toast.error("Choose two different colours.");
    const scope = selected.length ? selected : stones.filter((s) => s.active);
    const targets = scope.filter((s) => s.colorId === from);
    if (!targets.length) return toast.info("No stones of that colour to replace.");
    ops.recolor(targets, toColor);
    toast.success(`Recoloured ${targets.length.toLocaleString("en")} stones.`);
  }
  function replaceSize() {
    const from = fromSize || stats.bySize[0]?.id;
    if (!from || !toSize || from === toSize) return toast.error("Choose two different sizes.");
    const scope = selected.length ? selected : stones.filter((s) => s.active);
    const targets = scope.filter((s) => s.sizeId === from);
    if (!targets.length) return toast.info("No stones of that size to replace.");
    ops.resize(targets, toSize);
  }

  return (
    <aside className="flex w-64 shrink-0 flex-col overflow-y-auto border-l border-line bg-surface" aria-label="Properties">
      <h2 className={heading}>{selected.length > 1 ? `${selected.length.toLocaleString("en")} stones selected` : one ? "Selected stone" : "Selection"}</h2>
      <div className="space-y-3 px-3 pb-3">
        {selected.length === 0 && <p className="text-xs text-ink-faint">Nothing selected. Click a stone, or drag a box around several.</p>}
        {one && (
          <>
            <dl className="tabular grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <dt className="text-ink-faint">Stone ID</dt><dd className="text-right font-medium">{stoneLabel(one.id)}</dd>
              <dt className="text-ink-faint">Diameter</dt><dd className="text-right">{one.d} mm</dd>
              <dt className="text-ink-faint">Radius</dt><dd className="text-right">{Number((one.d / 2).toFixed(3))} mm</dd>
            </dl>
            <div className="grid grid-cols-2 gap-2">
              <Field label="X from left"><NumberInput key={`x${one.id}`} value={one.x} step={0.1} suffix="mm" onChange={(v) => ops.moveTo(one, v, one.y)} /></Field>
              <Field label="Y from top"><NumberInput key={`y${one.id}`} value={one.y} step={0.1} suffix="mm" onChange={(v) => ops.moveTo(one, one.x, v)} /></Field>
            </div>
          </>
        )}
        {selected.length > 0 && (
          <>
            <Field label="Size">
              <Select value={common("sizeId")} onChange={(e) => e.target.value && ops.resize(selected, e.target.value)}>
                {!common("sizeId") && <option value="">Mixed</option>}
                {sizeOptions.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.diameterMm} mm)</option>)}
              </Select>
            </Field>
            <Field label="Colour">
              <div className="flex items-center gap-2">
                <Swatch hex={colorById.get(common("colorId"))?.hex ?? "transparent"} size={20} />
                <Select value={common("colorId")} onChange={(e) => e.target.value && ops.recolor(selected, e.target.value)}>
                  {!common("colorId") && <option value="">Mixed</option>}
                  {colorOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </div>
            </Field>
            <div className="flex gap-2">
              <Button size="sm" onClick={ops.duplicateSelection}><Copy className="size-3.5" /> Duplicate</Button>
              <Button size="sm" variant="danger" onClick={ops.deleteSelection}><Trash2 className="size-3.5" /> Delete</Button>
            </div>
          </>
        )}
      </div>

      <h2 className={clsx(heading, "border-t border-line")}>New stones and tools</h2>
      <div className="space-y-2 px-3 pb-3">
        <Field label="Size">
          <Select value={brush.sizeId} onChange={(e) => setBrush({ sizeId: e.target.value })}>
            {sizeOptions.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.diameterMm} mm)</option>)}
          </Select>
        </Field>
        <Field label="Colour">
          <div className="flex items-center gap-2">
            <Swatch hex={colorById.get(brush.colorId)?.hex ?? "transparent"} size={20} />
            <Select value={brush.colorId} onChange={(e) => setBrush({ colorId: e.target.value })}>
              {colorOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
        </Field>
      </div>

      <h2 className={clsx(heading, "border-t border-line")}>Replace {selected.length ? "in selection" : "in whole design"}</h2>
      <div className="space-y-3 px-3 pb-3">
        <div className="space-y-1.5">
          <Field label="Colour">
            <Select value={fromColor || stats.byColor[0]?.id || ""} onChange={(e) => setFromColor(e.target.value)}>{stats.byColor.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          </Field>
          <Field label="becomes">
            <Select value={toColor} onChange={(e) => setToColor(e.target.value)}><option value="">Choose…</option>{colorOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          </Field>
          <Button size="sm" onClick={replaceColor}>Replace colour</Button>
        </div>
        <div className="space-y-1.5">
          <Field label="Size">
            <Select value={fromSize || stats.bySize[0]?.id || ""} onChange={(e) => setFromSize(e.target.value)}>{stats.bySize.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
          </Field>
          <Field label="becomes">
            <Select value={toSize} onChange={(e) => setToSize(e.target.value)}><option value="">Choose…</option>{sizeOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
          </Field>
          <Button size="sm" onClick={replaceSize}>Replace size</Button>
        </div>
      </div>

      <h2 className={clsx(heading, "border-t border-line")}>Physical checks</h2>
      <div className="space-y-2.5 px-3 pb-4 text-xs">
        <Toggle label="Enforce spacing while editing" hint="Blocks moves, new stones and resizes that would break the clearance or leave the printable area." checked={enforce} onChange={setEnforce} />
        {[
          { label: "Too close to a neighbour", set: issues.tooClose },
          { label: "Outside the printable area", set: issues.outOfBounds },
        ].map((row) => (
          <div key={row.label} className="flex items-center justify-between">
            <span className={row.set.size ? "font-medium text-bad" : "text-ink-soft"}>{row.label}: <span className="tabular">{row.set.size.toLocaleString("en")}</span></span>
            {row.set.size > 0 && <Button size="sm" onClick={() => setSelection(row.set)}>Select</Button>}
          </div>
        ))}
        {issues.tooClose.size + issues.outOfBounds.size === 0 && <p className="text-good">Every stone is within the canvas and correctly spaced.</p>}
        {sizeById.size === 0 && <p className="text-bad">The stone library is empty.</p>}
      </div>
    </aside>
  );
}

export function StatsBar({ stats, cursor, selectionCount }: { stats: DesignStats; cursor: { x: number; y: number } | null; selectionCount: number }) {
  return (
    <footer className="flex h-10 shrink-0 items-center gap-5 overflow-x-auto border-t border-line bg-surface px-3 text-xs" aria-label="Design statistics">
      <span className="whitespace-nowrap"><span className="text-ink-faint">Stones</span> <strong className="tabular">{stats.total.toLocaleString("en")}</strong></span>
      <span className="whitespace-nowrap"><span className="text-ink-faint">To buy (+{stats.wastagePercent}%)</span> <strong className="tabular">{stats.purchaseTotal.toLocaleString("en")}</strong></span>
      <span className="h-4 w-px shrink-0 bg-line" />
      <span className="flex items-center gap-3">
        {stats.byColor.map((c) => (
          <span key={c.id} className="flex items-center gap-1 whitespace-nowrap" title={c.name}><Swatch hex={c.hex} size={10} /><span className="tabular">{c.count.toLocaleString("en")}</span></span>
        ))}
      </span>
      <span className="h-4 w-px shrink-0 bg-line" />
      <span className="flex items-center gap-3">
        {stats.bySize.map((z) => (
          <span key={z.id} className="whitespace-nowrap"><span className="text-ink-faint">{z.name}</span> <span className="tabular">{z.count.toLocaleString("en")}</span></span>
        ))}
      </span>
      <span className="ml-auto flex items-center gap-4 whitespace-nowrap text-ink-faint">
        {selectionCount > 0 && <span className="tabular text-ink">{selectionCount.toLocaleString("en")} selected</span>}
        <span className="tabular w-36 text-right">{cursor ? `X ${cursor.x.toFixed(1)}  Y ${cursor.y.toFixed(1)} mm` : ""}</span>
      </span>
    </footer>
  );
}
