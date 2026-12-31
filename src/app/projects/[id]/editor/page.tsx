"use client";
import { ArrowLeft, BarChart3, Download, Maximize, Minus, Plus, Redo2, Save, SlidersHorizontal, Undo2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { edgeDetect } from "@/core/image/ops";
import { ClearanceTable } from "@/core/placement/clearance";
import { buildIndex, validateDesign } from "@/core/placement/validate";
import { packStones, unpackStones, type StonePayload } from "@/core/project";
import { computeStats } from "@/core/stats";
import { fitImageRect, printableArea } from "@/core/units";
import { EditorCanvas, type EditorCanvasHandle } from "@/components/editor/editor-canvas";
import { LeftPanel, RightPanel, StatsBar } from "@/components/editor/panels";
import { ExportPanel } from "@/components/export-panel";
import { Button, ErrorNote, Modal, Spinner } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import type { Rules } from "@/lib/editor-actions";
import { createOps } from "@/lib/editor-ops";
import { useEditor, type Tool } from "@/lib/editor-store";
import { buildExportContext } from "@/lib/export-context";
import { loadRaster, rasterToCanvas } from "@/lib/image-client";
import { useInventory, useLibrary, useSettings } from "@/lib/library";
import { canvasToBlob, renderDesign } from "@/lib/render";
import { toast } from "@/lib/toast";
import type { ProjectDetail } from "@/server/projects";

const CSS_PX_PER_MM = 96 / 25.4;
const TOOL_KEYS: Record<string, Tool> = { v: "select", m: "move", a: "add", d: "delete", c: "paint", s: "resize", h: "pan" };

export default function EditorPage() {
  const { id } = useParams<{ id: string }>();
  const projectApi = useApi<{ project: ProjectDetail }>(`/api/projects/${id}`);
  const lib = useLibrary();
  const inv = useInventory();
  const { settings } = useSettings();
  const project = projectApi.data?.project ?? null;
  const config = project?.config ?? null;

  const stones = useEditor((s) => s.stones);
  const selection = useEditor((s) => s.selection);
  const version = useEditor((s) => s.version);
  const savedVersion = useEditor((s) => s.savedVersion);
  const canUndo = useEditor((s) => s.undoStack.length > 0);
  const canRedo = useEditor((s) => s.redoStack.length > 0);
  const enforce = useEditor((s) => s.enforceRules);

  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [reference, setReference] = useState<HTMLCanvasElement | null>(null);
  const [outline, setOutline] = useState<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<EditorCanvasHandle>(null);
  const dirty = version !== savedVersion;

  // ---- Load stones once the project and library are known --------------------
  useEffect(() => {
    if (!project || !lib.sizes || !lib.colors || loaded) return;
    let cancelled = false;
    api<StonePayload>(`/api/projects/${id}/stones`).then(
      (payload) => {
        if (cancelled) return;
        const pick = <T extends { id: string; enabled: boolean }>(list: T[], preferred: string[]) => list.find((x) => preferred.includes(x.id))?.id ?? list.find((x) => x.enabled)?.id ?? list[0]?.id ?? "";
        const sortedSizes = [...lib.sizes!].sort((a, b) => a.diameterMm - b.diameterMm);
        useEditor.getState().load(unpackStones(payload), { sizeId: pick(sortedSizes, project.config.sizeIds), colorId: pick(lib.colors!, project.config.colorIds) });
        setLoaded(true);
      },
      (e) => !cancelled && setLoadError(e.message),
    );
    return () => { cancelled = true; };
  }, [project, lib.sizes, lib.colors, loaded, id]);

  // Reference image and its outline, for the layers that show them.
  const imageUrl = project?.processedImageUrl ?? project?.originalImageUrl ?? null;
  useEffect(() => {
    if (!imageUrl) return;
    let cancelled = false;
    loadRaster(imageUrl, 1400).then((raster) => {
      if (cancelled) return;
      setReference(rasterToCanvas(raster));
      const edges = edgeDetect(raster);
      for (let i = 0; i < edges.data.length; i += 4) {
        const strength = 255 - edges.data[i];
        edges.data[i] = 0; edges.data[i + 1] = 200; edges.data[i + 2] = 255;
        edges.data[i + 3] = Math.min(255, strength * 2);
      }
      setOutline(rasterToCanvas(edges));
    }, () => {});
    return () => { cancelled = true; };
  }, [imageUrl]);

  // ---- Derived data, all from the same stone list ----------------------------
  const sizes = lib.sizes, colors = lib.colors;
  const sizeById = useMemo(() => new Map((sizes ?? []).map((s) => [s.id, s])), [sizes]);
  const hexById = useMemo(() => new Map((colors ?? []).map((c) => [c.id, c.hex])), [colors]);
  const hexOf = useCallback((cid: string) => hexById.get(cid) ?? "#888888", [hexById]);
  const getSize = useCallback((sid: string) => sizeById.get(sid), [sizeById]);
  const area = useMemo(() => (config ? printableArea(config.canvas) : { x: 0, y: 0, w: 1, h: 1 }), [config]);
  const imageRect = useMemo(() => (config?.imageAspect ? fitImageRect(config.imageAspect, config.canvas, config.canvas.fit, config.canvas.imageScale) : null), [config]);
  const stats = useMemo(() => computeStats(stones, sizes ?? [], colors ?? [], config?.wastagePercent ?? 10), [stones, sizes, colors, config?.wastagePercent]);
  const clearance = useMemo(() => new ClearanceTable(sizes ?? [], config?.placement ?? { clearance: { mode: "library" }, allowOverlap: false }), [sizes, config?.placement]);
  const rules = useMemo<Rules>(() => ({ enforce, area, clearance, index: buildIndex(stones) }), [enforce, area, clearance, stones]);
  const issues = useMemo(
    () => validateDesign(stones, sizes ?? [], area, config?.placement ?? { clearance: { mode: "library" }, allowOverlap: false }),
    [stones, sizes, area, config?.placement],
  );
  const flagged = useMemo(() => new Set([...issues.tooClose, ...issues.outOfBounds]), [issues]);
  const ops = useMemo(() => createOps(() => rules, getSize), [rules, getSize]);

  // ---- Save: the only moment the database is written -------------------------
  const save = useCallback(async () => {
    if (!project || !config || saving) return;
    const state = useEditor.getState();
    const at = state.version;
    setSaving(true);
    try {
      await api(`/api/projects/${id}/stones`, { method: "PUT", json: { ...packStones(state.stones), ...(project.status === "ARCHIVED" ? {} : { status: state.stones.some((s) => s.active) ? "COMPLETED" : "DRAFT" }) } });
      state.markSaved(at);
      toast.success("Design saved.");
      const thumb = renderDesign(state.stones, hexOf, config.canvas, 480 / Math.max(config.canvas.widthMm, config.canvas.heightMm));
      const form = new FormData();
      form.set("kind", "thumbnail");
      form.set("file", await canvasToBlob(thumb), "thumbnail.png");
      await api(`/api/projects/${id}/image`, { form }).catch(() => {});
    } catch (e) {
      toast.error(`The design was not saved. ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }, [project, config, saving, id, hexOf]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // ---- Keyboard --------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, select, textarea, dialog")) return;
      const st = useEditor.getState();
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z") { e.preventDefault(); if (e.shiftKey) st.redo(); else st.undo(); }
      else if (mod && k === "y") { e.preventDefault(); st.redo(); }
      else if (mod && k === "s") { e.preventDefault(); void save(); }
      else if (mod && k === "a") { e.preventDefault(); ops.selectAll(); }
      else if (mod && k === "d") { e.preventDefault(); ops.duplicateSelection(); }
      else if (mod) return;
      else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); ops.deleteSelection(); }
      else if (e.key === "Escape") st.setSelection([]);
      else if (e.key.startsWith("Arrow")) {
        if (!st.selection.size) return;
        e.preventDefault();
        const step = e.shiftKey ? 1 : 0.1;
        ops.nudge(e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0, e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0);
      }
      else if (e.key === "+" || e.key === "=") canvasRef.current?.zoomBy(1.25);
      else if (e.key === "-") canvasRef.current?.zoomBy(0.8);
      else if (e.key === "0") canvasRef.current?.fit();
      else if (TOOL_KEYS[k]) st.setTool(TOOL_KEYS[k]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ops, save]);

  const exportContext = useCallback(
    () => (project && config && sizes && colors && settings ? buildExportContext({ name: project.name, status: project.status, config, sizes, colors, stones: useEditor.getState().stones, inventory: inv.items ?? [], settings }) : null),
    [project, config, sizes, colors, settings, inv.items],
  );

  const error = projectApi.error ?? lib.error ?? loadError;
  if (error) return <div className="p-6"><ErrorNote>{error}</ErrorNote></div>;
  if (!project || !config || !sizes || !colors || !loaded) return <div className="p-6"><Spinner label="Opening design…" /></div>;

  const iconButton = "flex size-8 items-center justify-center rounded-md text-ink-soft hover:bg-sunken hover:text-ink disabled:opacity-35 disabled:hover:bg-transparent";
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-3">
        <Link href="/projects" aria-label="Back to projects" title="Back to projects" className={iconButton}><ArrowLeft className="size-4" /></Link>
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold leading-tight">{project.name}</h1>
          <p className="tabular text-[11px] leading-tight text-ink-faint">
            {config.canvas.widthMm} × {config.canvas.heightMm} mm · <span className={dirty ? "text-warn" : ""}>{dirty ? "Unsaved changes" : "All changes saved"}</span>
          </p>
        </div>
        <div className="ml-4 flex items-center">
          <button type="button" className={iconButton} disabled={!canUndo} onClick={() => useEditor.getState().undo()} aria-label="Undo" title="Undo (Ctrl/Cmd+Z)"><Undo2 className="size-4" /></button>
          <button type="button" className={iconButton} disabled={!canRedo} onClick={() => useEditor.getState().redo()} aria-label="Redo" title="Redo (Ctrl/Cmd+Shift+Z)"><Redo2 className="size-4" /></button>
        </div>
        <div className="ml-2 flex items-center">
          <button type="button" className={iconButton} onClick={() => canvasRef.current?.zoomBy(0.8)} aria-label="Zoom out" title="Zoom out (-)"><Minus className="size-4" /></button>
          <span className="tabular w-14 text-center text-xs text-ink-soft" title="100% is roughly life size on screen">{Math.round((zoom / CSS_PX_PER_MM) * 100)}%</span>
          <button type="button" className={iconButton} onClick={() => canvasRef.current?.zoomBy(1.25)} aria-label="Zoom in" title="Zoom in (+)"><Plus className="size-4" /></button>
          <button type="button" className={iconButton} onClick={() => canvasRef.current?.fit()} aria-label="Fit to window" title="Fit to window (0)"><Maximize className="size-4" /></button>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Link href={`/projects/${id}/setup`} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-ink-soft hover:bg-sunken hover:text-ink"><SlidersHorizontal className="size-3.5" /> Setup</Link>
          <Link href={`/projects/${id}/report`} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-ink-soft hover:bg-sunken hover:text-ink"><BarChart3 className="size-3.5" /> Report</Link>
          <Button size="sm" className="h-8" onClick={() => setExportOpen(true)}><Download className="size-3.5" /> Export</Button>
          <Button size="sm" className="h-8" variant="primary" busy={saving} disabled={!dirty} onClick={save}><Save className="size-3.5" /> Save</Button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <LeftPanel stats={stats} hasReference={!!reference} />
        <div className="relative min-w-0 flex-1">
          <EditorCanvas ref={canvasRef} canvas={config.canvas} area={area} hexOf={hexOf} getSize={getSize} rules={rules} ops={ops} flagged={flagged}
            reference={reference} outline={outline} imageRect={imageRect} onCursor={setCursor} onZoom={setZoom} />
          {stats.total === 0 && (
            <p className="pointer-events-none absolute inset-x-0 bottom-6 mx-auto w-fit rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink-soft shadow-card">
              This design has no stones yet. Use the Add tool to place them, or generate a design in Setup.
            </p>
          )}
        </div>
        <RightPanel ops={ops} sizes={sizes} colors={colors} stats={stats} issues={issues} />
      </div>
      <StatsBar stats={stats} cursor={cursor} selectionCount={selection.size} />
      <Modal open={exportOpen} onClose={() => setExportOpen(false)} title="Export design" wide>
        {dirty && <p className="mb-3 text-xs text-ink-faint">Exports use the design as it is on screen now, including unsaved changes.</p>}
        {exportOpen && <ExportPanel projectId={id} getContext={exportContext} />}
      </Modal>
    </div>
  );
}
