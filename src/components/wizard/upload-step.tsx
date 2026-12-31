"use client";
import clsx from "clsx";
import { RotateCw, Upload } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { applyGeometry, contentBounds } from "@/core/image/ops";
import { MAX_UPLOAD_BYTES } from "@/core/image/validate";
import { adjustedAspect } from "@/core/project";
import { DEFAULT_ADJUSTMENTS, type ImageAdjustments, type Raster } from "@/core/types";
import { Button, Card, CardHeader, ErrorNote, Slider, Spinner, Toggle } from "@/components/ui";
import { api } from "@/lib/api";
import { ACCEPTED_EXTENSIONS, ACCEPTED_TYPES, loadRaster } from "@/lib/image-client";
import type { StepProps } from "./types";

const CHECKER = "repeating-conic-gradient(#e9e7e2 0% 25%, #ffffff 0% 50%) 0 0 / 16px 16px";

export function UploadStep({ project, config, update, source, previewUrl, onUploaded }: StepProps & { onUploaded: (raster: Raster, url: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const adj = config.adjustments;

  const setAdj = (patch: Partial<ImageAdjustments>) => {
    const next = { ...adj, ...patch };
    update({ adjustments: next, ...(source ? { imageAspect: adjustedAspect(source.width, source.height, next) } : {}) });
  };

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    const okType = ACCEPTED_TYPES.includes(file.type) || /\.(png|jpe?g|webp|svg)$/i.test(file.name);
    if (!okType) return setError("Please choose a PNG, JPG, WebP or SVG image.");
    if (file.size > MAX_UPLOAD_BYTES) return setError("The image is larger than 25 MB. Please upload a smaller file.");
    setBusy(true);
    try {
      const raster = await loadRaster(file); // proves the file really is a readable image
      const form = new FormData();
      form.set("kind", "original");
      form.set("file", file);
      const { url } = await api<{ url: string }>(`/api/projects/${project.id}/image`, { form });
      onUploaded(raster, url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  // Transparent space around the design, measured on the image as rotated.
  const emptyEdges = useMemo(() => (source ? contentBounds(applyGeometry(source, { rotation: adj.rotation, crop: null })) : null), [source, adj.rotation]);
  const crop = adj.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const trim = { left: crop.x, top: crop.y, right: 1 - crop.x - crop.w, bottom: 1 - crop.y - crop.h };
  const setTrim = (side: keyof typeof trim, v: number) => {
    const t = { ...trim, [side]: v };
    // Never let opposite sides meet: keep at least 5% of the image.
    if (t.left + t.right > 0.95) t[side === "left" ? "left" : "right"] = 0.95 - (side === "left" ? t.right : t.left);
    if (t.top + t.bottom > 0.95) t[side === "top" ? "top" : "bottom"] = 0.95 - (side === "top" ? t.bottom : t.top);
    const c = { x: t.left, y: t.top, w: 1 - t.left - t.right, h: 1 - t.top - t.bottom };
    setAdj({ crop: c.x === 0 && c.y === 0 && c.w === 1 && c.h === 1 ? null : c });
  };
  const pct = (v: number) => `${Math.round(v * 100)}%`;

  const dropzone = (
    <div
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); void handleFile(e.dataTransfer.files[0]); }}
      className={clsx("flex flex-col items-center justify-center rounded-lg border border-dashed px-6 text-center transition-colors", source ? "py-5" : "py-16", dragging ? "border-accent bg-accent-soft" : "border-line-strong bg-surface")}
    >
      {busy ? <Spinner label="Reading image…" /> : (
        <>
          <Upload className="size-5 text-ink-faint" aria-hidden />
          <p className="mt-2 text-sm font-medium">{source ? "Drop a different image here" : "Drag and drop an image here"}</p>
          <p className="mt-0.5 text-xs text-ink-faint">PNG, JPG, WebP or SVG, up to 25 MB</p>
          <Button className="mt-3" variant={source ? "secondary" : "primary"} onClick={() => input.current?.click()}>{source ? "Replace image" : "Choose image"}</Button>
        </>
      )}
      <input ref={input} type="file" accept={ACCEPTED_EXTENSIONS} className="sr-only" aria-label="Image file" onChange={(e) => handleFile(e.target.files?.[0])} />
    </div>
  );

  return (
    <div className="space-y-5">
      {dropzone}
      {error && <ErrorNote>{error}</ErrorNote>}
      {source && (
        <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
          <Card>
            <CardHeader title="Preview" description="Your uploaded file is never changed. Adjustments only affect how the design is generated." />
            <div className="grid grid-cols-2 gap-4 p-4">
              {[{ label: "Original", src: project.originalImageUrl }, { label: "Prepared for placement", src: previewUrl }].map((v) => (
                <figure key={v.label}>
                  <div className="flex aspect-square items-center justify-center overflow-hidden rounded-md border border-line" style={{ background: CHECKER }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {v.src ? <img src={v.src} alt={v.label} className="max-h-full max-w-full object-contain" /> : <Spinner />}
                  </div>
                  <figcaption className="mt-1.5 text-xs text-ink-faint">{v.label}</figcaption>
                </figure>
              ))}
            </div>
            <p className="tabular border-t border-line px-4 py-2.5 text-xs text-ink-faint">
              Working image {source.width} × {source.height} px. Pixels are only used to read colours and shapes; the physical size is set in the next step.
            </p>
          </Card>
          <Card>
            <CardHeader title="Prepare image" action={<Button size="sm" variant="ghost" onClick={() => setAdj({ ...DEFAULT_ADJUSTMENTS })}>Reset</Button>} />
            <div className="space-y-4 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-ink-soft">Rotation: {adj.rotation}°</span>
                <Button size="sm" onClick={() => setAdj({ rotation: ((adj.rotation + 90) % 360) as ImageAdjustments["rotation"], crop: null })}><RotateCw className="size-3.5" /> Rotate 90°</Button>
              </div>
              <fieldset className="space-y-2">
                <div className="mb-1 flex items-center justify-between">
                  <legend className="text-xs font-medium text-ink-soft">Crop (trim each side)</legend>
                  {emptyEdges && <Button size="sm" onClick={() => setAdj({ crop: emptyEdges })}>Trim empty edges</Button>}
                </div>
                {emptyEdges && !adj.crop && (
                  <p className="text-xs text-ink-faint">
                    This image has empty space around the design. Trimming it lets the design use the whole canvas, about {Math.round((1 / Math.max(emptyEdges.w, emptyEdges.h) - 1) * 100)}% larger.
                  </p>
                )}
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  {(["left", "right", "top", "bottom"] as const).map((side) => (
                    <Slider key={side} label={side[0].toUpperCase() + side.slice(1)} value={trim[side]} min={0} max={0.9} step={0.01} format={pct} onChange={(v) => setTrim(side, v)} />
                  ))}
                </div>
              </fieldset>
              <Slider label="Brightness" value={adj.brightness} min={-100} max={100} onChange={(v) => setAdj({ brightness: v })} />
              <Slider label="Contrast" value={adj.contrast} min={-100} max={100} onChange={(v) => setAdj({ contrast: v })} />
              <div className="space-y-2.5 border-t border-line pt-3">
                <Toggle label="Remove background" hint="Makes the colour around the subject transparent, so no stones are placed there." checked={adj.removeBackground} onChange={(v) => setAdj({ removeBackground: v })} />
                {adj.removeBackground && <Slider label="Background tolerance" value={adj.backgroundTolerance} min={0} max={60} onChange={(v) => setAdj({ backgroundTolerance: v })} />}
                <Toggle label="Grayscale" checked={adj.grayscale} onChange={(v) => setAdj({ grayscale: v })} />
                <Toggle label="Invert" checked={adj.invert} onChange={(v) => setAdj({ invert: v })} />
                <Toggle label="Edge detection" hint="Turns the image into its outlines." checked={adj.edgeDetect} onChange={(v) => setAdj({ edgeDetect: v })} />
                <Toggle label="Threshold" hint="Reduces the image to black and white." checked={adj.threshold !== null} onChange={(v) => setAdj({ threshold: v ? 128 : null })} />
                {adj.threshold !== null && <Slider label="Threshold level" value={adj.threshold} min={1} max={254} onChange={(v) => setAdj({ threshold: v })} />}
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
