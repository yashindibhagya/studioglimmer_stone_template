"use client";
import Link from "next/link";
import { Pipette, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { normalizeHex, rgbToHex } from "@/core/color";
import { applyTone, resize } from "@/core/image/ops";
import { describeColor, extractPalette } from "@/core/image/palette";
import type { Raster } from "@/core/types";
import { Button, Card, CardHeader, Field, Input, Notice, NumberInput, Swatch, td, th } from "@/components/ui";
import { api } from "@/lib/api";
import type { ColorRecord } from "@/lib/library";
import { toast } from "@/lib/toast";
import type { StepProps } from "./types";

const toggleId = (list: string[], id: string, on: boolean) => (on ? [...new Set([...list, id])] : list.filter((x) => x !== id));

export function SizesStep({ config, update, sizes }: StepProps) {
  const visible = sizes.filter((s) => s.enabled || config.sizeIds.includes(s.id));
  const selected = visible.filter((s) => config.sizeIds.includes(s.id));
  return (
    <Card>
      <CardHeader
        title="Stone sizes for this design"
        description="Choose every size you want the engine to be able to use. Mixed placement needs at least two."
        action={<Link href="/library" className="text-xs text-ink-soft underline underline-offset-2">Edit library</Link>}
      />
      <table className="w-full">
        <thead><tr className="border-b border-line"><th className={th}>Use</th><th className={th}>Size</th><th className={th}>Diameter</th><th className={th}>Clearance</th><th className={th}>Centre-to-centre spacing</th></tr></thead>
        <tbody>
          {visible.map((s) => (
            <tr key={s.id} className="border-b border-line last:border-0">
              <td className={td}><input type="checkbox" aria-label={`Use ${s.name}`} className="size-4" checked={config.sizeIds.includes(s.id)} onChange={(e) => update({ sizeIds: toggleId(config.sizeIds, s.id, e.target.checked) })} /></td>
              <td className={td}>
                <span className="flex items-center gap-2.5">
                  <span className="flex w-7 justify-center"><span className="rounded-full bg-ink" style={{ width: s.diameterMm * 3.5, height: s.diameterMm * 3.5 }} /></span>
                  <span className="font-medium">{s.name}</span>
                </span>
              </td>
              <td className={`${td} tabular`}>{s.diameterMm} mm</td>
              <td className={`${td} tabular`}>{s.clearanceMm} mm</td>
              <td className={`${td} tabular text-ink-soft`}>{Number((s.diameterMm + s.clearanceMm).toFixed(3))} mm</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="border-t border-line p-4">
        {selected.length === 0
          ? <Notice>Select at least one stone size to continue.</Notice>
          : <p className="text-xs text-ink-faint">{selected.length} size{selected.length === 1 ? "" : "s"} selected: {selected.map((s) => s.name).join(", ")}. Diameters come from your library; change them there if your supplier’s stones measure differently.</p>}
      </div>
    </Card>
  );
}

interface ColourRow {
  key: string;
  name: string;
  hex: string;
  /** Share of the image, for colours read from it. */
  share: number | null;
  /** The stone colour record, once it exists in the library. */
  record: ColorRecord | null;
}

export function ColoursStep({ config, update, colors, geometry, reloadLibrary }: StepProps) {
  const [busy, setBusy] = useState(false);
  const p = config.placement;
  const adjustments = config.adjustments;
  // The design's own colours, read from the image as it will be generated (after crop, tone
  // changes and background removal). Blended edge pixels are not counted as colours.
  const prepared = useMemo(() => {
    if (!geometry) return null;
    const scale = Math.min(1, 1000 / Math.max(geometry.width, geometry.height));
    const sized = scale < 1 ? resize(geometry, Math.max(1, Math.round(geometry.width * scale)), Math.max(1, Math.round(geometry.height * scale))) : geometry;
    return applyTone(sized, adjustments);
  }, [geometry, adjustments]);
  const found = useMemo(() => (prepared ? extractPalette(prepared) : []), [prepared]);

  const byHex = new Map(colors.map((c) => [c.hex.toLowerCase(), c]));
  const fromImage = found.length > 0;
  // With an image, the list is exactly the image's colours. Without one (manual designs) it is the library.
  const rows: ColourRow[] = fromImage
    ? found.map((f) => ({ key: f.hex, name: describeColor(f.hex), hex: f.hex, share: f.share, record: byHex.get(f.hex.toLowerCase()) ?? null }))
    : colors.filter((c) => c.enabled || config.colorIds.includes(c.id)).map((c) => ({ key: c.id, name: c.name, hex: c.hex, share: null, record: c }));
  const rowIds = new Set(rows.flatMap((r) => (r.record ? [r.record.id] : [])));
  // Colours chosen earlier that are not in this image. Shown so they can be removed, never hidden.
  const others = colors.filter((c) => config.colorIds.includes(c.id) && !rowIds.has(c.id));
  const isOn = (r: ColourRow) => !!r.record && config.colorIds.includes(r.record.id);
  const selectedCount = config.colorIds.filter((id) => colors.some((c) => c.id === id)).length;

  const apply = (colorIds: string[], fitMax: boolean) =>
    update({ colorIds, placement: { ...p, skipColorIds: p.skipColorIds.filter((id) => colorIds.includes(id)), ...(fitMax ? { maxColors: Math.max(1, colorIds.length) } : {}) } });

  /** Image colours become stone colours in the library the first time they are selected. */
  async function ensureRecords(wanted: ColourRow[]): Promise<string[]> {
    const ids: string[] = [];
    let created = false;
    for (const r of wanted) {
      if (r.record) { ids.push(r.record.id); continue; }
      const { item } = await api<{ item: ColorRecord }>("/api/colors", { json: { name: `${r.name} ${r.hex.toUpperCase()}`, hex: r.hex, enabled: true } });
      ids.push(item.id);
      created = true;
    }
    if (created) await reloadLibrary();
    return ids;
  }

  async function toggle(r: ColourRow, on: boolean) {
    if (!on) return r.record && apply(config.colorIds.filter((id) => id !== r.record!.id), false);
    setBusy(true);
    try {
      const [id] = await ensureRecords([r]);
      const next = [...new Set([...config.colorIds, id])];
      update({ colorIds: next, placement: { ...p, maxColors: Math.max(p.maxColors, next.length) } });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** Adds a colour picked from the palette or the image, and selects it. */
  async function addColour(hex: string) {
    const existing = byHex.get(hex.toLowerCase());
    if (existing && config.colorIds.includes(existing.id)) return toast.info(`${existing.name} is already selected.`);
    setBusy(true);
    try {
      const [id] = await ensureRecords([{ key: hex, name: describeColor(hex), hex, share: null, record: existing ?? null }]);
      const next = [...new Set([...config.colorIds, id])];
      update({ colorIds: next, placement: { ...p, maxColors: Math.max(p.maxColors, next.length) } });
      toast.success(`${hex.toUpperCase()} added to this design.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function selectAll() {
    setBusy(true);
    try {
      apply(await ensureRecords(rows), true);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const setSkip = (id: string, on: boolean) => update({ placement: { ...p, skipColorIds: toggleId(p.skipColorIds, id, on) } });
  const noneOfImage = fromImage && !rows.some(isOn);

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
      <Card>
        <CardHeader
          title="Stone colours for this design"
          description={fromImage ? "The colours found in your image. Each one becomes a stone colour with exactly that shade." : "Choose the stone colours to work with."}
          action={
            <span className="flex gap-2">
              <Button size="sm" busy={busy} onClick={selectAll}>Select all</Button>
              <Button size="sm" disabled={busy} onClick={() => apply([], false)}>Clear</Button>
            </span>
          }
        />
        {geometry && !fromImage && <div className="border-b border-line p-4"><Notice>No colours could be read from the image. It may be fully transparent after background removal, so your stone library is shown instead.</Notice></div>}
        <ul className="grid gap-px bg-line sm:grid-cols-2">
          {rows.map((r) => {
            const on = isOn(r);
            return (
              <li key={r.key} className="flex items-center gap-3 bg-surface px-4 py-2.5">
                <input type="checkbox" id={`col-${r.key}`} className="size-4" checked={on} disabled={busy} onChange={(e) => void toggle(r, e.target.checked)} />
                <Swatch hex={r.hex} size={24} />
                <label htmlFor={`col-${r.key}`} className="min-w-0 flex-1 cursor-pointer">
                  <span className="block truncate text-sm font-medium">{r.name}</span>
                  <span className="tabular block text-xs text-ink-faint">
                    {r.hex.toUpperCase()}{r.share !== null && ` · ${r.share < 0.1 ? (r.share * 100).toFixed(1) : Math.round(r.share * 100)}% of image`}
                  </span>
                </label>
                {on && r.record && (
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-ink-soft" title="Areas of this colour get no stones, for example the backing colour.">
                    <input type="checkbox" checked={p.skipColorIds.includes(r.record.id)} onChange={(e) => setSkip(r.record!.id, e.target.checked)} /> Leave empty
                  </label>
                )}
              </li>
            );
          })}
        </ul>
        {noneOfImage && (
          <div className="border-t border-line p-4">
            <Notice action={<Button size="sm" variant="primary" busy={busy} onClick={selectAll}>Use these colours</Button>}>None of the image’s colours is selected yet.</Notice>
          </div>
        )}
        {others.length > 0 && (
          <div className="border-t border-line">
            <div className="flex items-center justify-between gap-3 px-4 pt-3">
              <p className="text-xs text-ink-soft">{fromImage ? "Also selected for this design. These are not colours of your image, but stones in these colours will still be used wherever they are the closest match. Remove any you do not want." : "Selected colours that are switched off in the library."}</p>
              <Button size="sm" disabled={busy} onClick={() => apply(config.colorIds.filter((id) => rowIds.has(id)), false)}>Remove all</Button>
            </div>
            <ul className="grid gap-px sm:grid-cols-2">
              {others.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
                  <Swatch hex={c.hex} size={24} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{c.name.replace(new RegExp(`\\s*${c.hex}$`, "i"), "")}</span>
                    <span className="tabular block text-xs text-ink-faint">{c.hex.toUpperCase()}</span>
                  </span>
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-ink-soft" title="Areas of this colour get no stones, for example the backing colour.">
                    <input type="checkbox" checked={p.skipColorIds.includes(c.id)} onChange={(e) => setSkip(c.id, e.target.checked)} /> Leave empty
                  </label>
                  <Button size="sm" variant="ghost" onClick={() => apply(config.colorIds.filter((id) => id !== c.id), false)}>Remove</Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {selectedCount === 0 && !noneOfImage && <div className="border-t border-line p-4"><Notice>Select at least one colour to continue.</Notice></div>}
      </Card>
      <Card className="lg:row-span-2 lg:self-start">
        <CardHeader title="Colour matching" />
        <div className="space-y-4 p-4">
          <Field label="Maximum colours in the design" hint="If the image needs more, similar colours are merged into the nearest one that stays.">
            <NumberInput value={p.maxColors} min={1} max={Math.max(1, selectedCount)} step={1} onChange={(v) => update({ placement: { ...p, maxColors: Math.max(1, Math.round(v)) } })} />
          </Field>
          <p className="text-xs text-ink-faint">
            Tip: tick “Leave empty” for the colour of your backing. Those areas of the image then stay bare instead of being filled with stones.
          </p>
          {fromImage && <p className="text-xs text-ink-faint">Selected image colours are added to your Stone Library, where you can rename them to match the stones you buy.</p>}
        </div>
      </Card>
      <AddColour image={prepared} busy={busy} onAdd={addColour} />
    </div>
  );
}

/** Lets the user add any colour: typed, chosen from a palette, or picked from the image with an eyedropper. */
function AddColour({ image, busy, onAdd }: { image: Raster | null; busy: boolean; onAdd: (hex: string) => void }) {
  const [hex, setHex] = useState("#d4a437");
  const [text, setText] = useState("#D4A437");
  const [hover, setHover] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !image) return;
    el.width = image.width;
    el.height = image.height;
    el.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
  }, [image]);

  const choose = (value: string) => {
    setHex(value);
    setText(value.toUpperCase());
  };
  /** The image colour under the pointer, or null over transparent parts. */
  const colourAt = (e: React.MouseEvent<HTMLCanvasElement>): string | null => {
    if (!image) return null;
    const box = e.currentTarget.getBoundingClientRect();
    const x = Math.min(image.width - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * image.width)));
    const y = Math.min(image.height - 1, Math.max(0, Math.floor(((e.clientY - box.top) / box.height) * image.height)));
    const i = (y * image.width + x) * 4;
    if (image.data[i + 3] < 128) return null;
    return rgbToHex({ r: image.data[i], g: image.data[i + 1], b: image.data[i + 2] });
  };

  return (
    <Card>
      <CardHeader title="Add a colour" description="Pick a colour from the image with the eyedropper, or choose any colour from the palette." />
      <div className="grid gap-5 p-4 md:grid-cols-[minmax(0,1fr)_240px]">
        {image ? (
          <div>
            <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-ink-soft"><Pipette className="size-3.5" aria-hidden /> Click anywhere on the image to pick that colour</p>
            {/* Checkerboard behind the image so transparent parts are recognisable. */}
            <div className="inline-block max-w-full rounded-md border border-line bg-[repeating-conic-gradient(#e7e5e0_0%_25%,#ffffff_0%_50%)] bg-[length:16px_16px] leading-none">
              <canvas
                ref={canvas}
                role="img"
                aria-label="Your image. Click to pick a colour from it."
                className="block max-h-80 max-w-full cursor-crosshair rounded-md"
                onMouseMove={(e) => setHover(colourAt(e))}
                onMouseLeave={() => setHover(null)}
                onClick={(e) => {
                  const picked = colourAt(e);
                  if (picked) choose(picked);
                  else toast.info("That part of the image is transparent.");
                }}
              />
            </div>
            <p className="tabular mt-2 flex h-5 items-center gap-2 text-xs text-ink-faint">
              {hover ? <><Swatch hex={hover} size={14} /> {hover.toUpperCase()} · {describeColor(hover)}</> : "Move over the image to preview a colour."}
            </p>
          </div>
        ) : (
          <p className="text-sm text-ink-soft">Upload an image to pick colours from it. You can still choose any colour from the palette.</p>
        )}
        <div className="space-y-3">
          <Field label="Colour to add">
            <div className="flex items-center gap-2">
              <input type="color" aria-label="Open the colour palette" value={hex} onChange={(e) => choose(e.target.value)} className="h-9 w-12 shrink-0 cursor-pointer rounded-md border border-line-strong bg-surface p-0.5" />
              <Input
                aria-label="Colour code"
                value={text}
                maxLength={7}
                spellCheck={false}
                onChange={(e) => {
                  setText(e.target.value);
                  const valid = normalizeHex(e.target.value);
                  if (valid) setHex(valid);
                }}
                onBlur={() => setText(hex.toUpperCase())}
              />
            </div>
          </Field>
          <div className="flex items-center gap-3 rounded-md border border-line p-3">
            <Swatch hex={hex} size={36} />
            <span>
              <span className="block text-sm font-medium">{describeColor(hex)}</span>
              <span className="tabular block text-xs text-ink-faint">{hex.toUpperCase()}</span>
            </span>
          </div>
          <Button variant="primary" busy={busy} onClick={() => onAdd(hex)}><Plus className="size-4" /> Add this colour</Button>
          <p className="text-xs text-ink-faint">The colour is added to this design and to your Stone Library.</p>
        </div>
      </div>
    </Card>
  );
}
