"use client";
import clsx from "clsx";
import { Check } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyGeometry, applyTone, resize } from "@/core/image/ops";
import { adjustedAspect, generationKey, packStones, unpackStones, type ProjectConfig, type StonePayload } from "@/core/project";
import type { Raster, Stone } from "@/core/types";
import { analysisSize, fitImageRect, validateCanvas } from "@/core/units";
import { CanvasStep } from "@/components/wizard/canvas-step";
import { GenerateStep, ReviewStep, type GenerationState } from "@/components/wizard/generate-steps";
import { ColoursStep, SizesStep } from "@/components/wizard/library-steps";
import { PlacementStep } from "@/components/wizard/placement-step";
import type { StepProps } from "@/components/wizard/types";
import { UploadStep } from "@/components/wizard/upload-step";
import { Button, ErrorNote, Spinner, StatusBadge } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { loadRaster, rasterToCanvas } from "@/lib/image-client";
import { useInventory, useLibrary, useSettings } from "@/lib/library";
import { runPlacement } from "@/lib/placement-client";
import { canvasToBlob, renderDesign } from "@/lib/render";
import { toast } from "@/lib/toast";
import type { ProjectDetail } from "@/server/projects";

const STEPS = ["Upload image", "Canvas", "Stone sizes", "Colours", "Placement", "Generate", "Review & export"];
const IDLE: GenerationState = { running: false, stage: "", fraction: 0, error: null, warnings: [], diagnostics: null, seconds: null };

/** Loads the project, then hands it to the wizard as its starting state. */
function WizardLoader() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const projectApi = useApi<{ project: ProjectDetail }>(`/api/projects/${id}`);
  if (projectApi.error) return <ErrorNote onRetry={projectApi.reload}>{projectApi.error}</ErrorNote>;
  const loaded = projectApi.data?.project;
  if (!loaded) return <Spinner label="Loading design…" />;
  const asked = Number(search.get("step"));
  return <Wizard key={loaded.id} initial={loaded} initialStep={asked >= 1 && asked <= 7 ? asked : Math.min(7, Math.max(1, loaded.config.wizardStep))} />;
}

function Wizard({ initial, initialStep }: { initial: ProjectDetail; initialStep: number }) {
  const id = initial.id;
  const router = useRouter();
  const lib = useLibrary();
  const inv = useInventory();
  const { settings } = useSettings();

  const [project, setProject] = useState<ProjectDetail>(initial);
  const [config, setConfig] = useState<ProjectConfig>(initial.config);
  const [step, setStepState] = useState(initialStep);
  const [source, setSource] = useState<Raster | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [stones, setStones] = useState<Stone[] | null>(null);
  const [gen, setGen] = useState<GenerationState>(IDLE);
  const [saveError, setSaveError] = useState<string | null>(null);

  // ---- Load ----------------------------------------------------------------
  useEffect(() => {
    api<StonePayload>(`/api/projects/${id}/stones`).then((payload) => setStones(unpackStones(payload)), () => setStones([]));
  }, [id]);

  useEffect(() => {
    if (!project.originalImageUrl || source) return;
    let cancelled = false;
    loadRaster(project.originalImageUrl).then((r) => !cancelled && setSource(r), () => !cancelled && toast.error("The saved image could not be loaded. Please upload it again."));
    return () => { cancelled = true; };
  }, [project.originalImageUrl, source]);

  // ---- Save (debounced) ----------------------------------------------------
  const pending = useRef<ProjectConfig | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    if (validateCanvas(next.canvas).length) return; // keep typing; an invalid size is not saved
    try {
      await api(`/api/projects/${id}`, { method: "PATCH", json: { config: next } });
      setSaveError(null);
    } catch (e) {
      setSaveError((e as Error).message);
    }
  }, [id]);
  const update = useCallback((patch: Partial<ProjectConfig>) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      pending.current = next;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 700);
      return next;
    });
  }, [flush]);
  useEffect(() => () => void flush(), [flush]);

  // ---- Image preparation ---------------------------------------------------
  const { rotation, crop } = config.adjustments;
  const geometry = useMemo(() => (source ? applyGeometry(source, { rotation, crop }) : null), [source, rotation, crop]);
  const adjustments = config.adjustments;
  useEffect(() => {
    if (!geometry) return;
    const t = setTimeout(() => {
      const k = Math.min(1, 520 / Math.max(geometry.width, geometry.height));
      const small = applyTone(resize(geometry, geometry.width * k, geometry.height * k), adjustments);
      setPreviewUrl(rasterToCanvas(small).toDataURL("image/png"));
    }, 120);
    return () => clearTimeout(t);
  }, [geometry, adjustments]);

  // ---- Derived state -------------------------------------------------------
  const sizes = lib.sizes, colors = lib.colors;
  const key = useMemo(() => (sizes && colors ? generationKey(config, sizes, colors) : null), [config, sizes, colors]);
  const activeCount = stones?.filter((s) => s.active).length ?? 0;
  const stale = config.placement.mode !== "manual" && activeCount > 0 && config.generatedKey !== key;

  const blockers = useMemo(() => {
    const b: Record<number, string> = {};
    if (!project.originalImageUrl && config.placement.mode !== "manual") b[1] = "Upload an image to continue.";
    if (validateCanvas(config.canvas).length) b[2] = "Fix the canvas size to continue.";
    if (config.sizeIds.length === 0) b[3] = "Select at least one stone size.";
    if (config.colorIds.length === 0) b[4] = "Select at least one colour.";
    if (activeCount === 0 && config.placement.mode !== "manual") b[6] = "Generate the design to continue.";
    return b;
  }, [config, project.originalImageUrl, activeCount]);
  const firstBlocked = [1, 2, 3, 4, 5, 6].find((n) => blockers[n]) ?? 7;

  const goTo = (n: number) => {
    const target = Math.max(1, Math.min(7, n, firstBlocked));
    setStepState(target);
    if (target > config.wizardStep) update({ wizardStep: target });
    router.replace(`/projects/${id}/setup?step=${target}`, { scroll: false });
  };

  // ---- Generate ------------------------------------------------------------
  async function generate() {
    if (!sizes || !colors || gen.running) return;
    const selectedSizes = sizes.filter((s) => config.sizeIds.includes(s.id)).map(({ id, name, diameterMm, clearanceMm }) => ({ id, name, diameterMm, clearanceMm }));
    const palette = colors.filter((c) => config.colorIds.includes(c.id)).map(({ id, name, hex }) => ({ id, name, hex }));
    const manual = config.placement.mode === "manual";
    if (!manual && !geometry) return setGen({ ...IDLE, error: "The image is still loading. Try again in a moment." });
    const aspect = geometry ? geometry.width / geometry.height : 1;
    const imageRect = fitImageRect(aspect, config.canvas, config.canvas.fit, config.canvas.imageScale);
    const smallest = Math.min(...selectedSizes.map((s) => s.diameterMm));
    const started = performance.now();
    setGen({ ...IDLE, running: true, stage: "Starting", fraction: 0.01 });
    try {
      await flush();
      await api(`/api/projects/${id}`, { method: "PATCH", json: { status: "PROCESSING" } });
      const { result, processed } = await runPlacement(
        { geometry: manual ? null : geometry, analysis: analysisSize(imageRect, smallest), adjustments: config.adjustments, input: { canvas: config.canvas, imageRect, sizes: selectedSizes, palette, settings: config.placement } },
        (p) => setGen((g) => ({ ...g, stage: p.stage, fraction: p.fraction * 0.9 })),
      );
      setGen((g) => ({ ...g, stage: "Saving stones", fraction: 0.93 }));
      await api(`/api/projects/${id}/stones`, { method: "PUT", json: { ...packStones(result.stones), status: "COMPLETED" } });
      // Keep the prepared image and a thumbnail with the project.
      const uploads: Promise<unknown>[] = [];
      const upload = (kind: string, blob: Blob) => {
        const form = new FormData();
        form.set("kind", kind);
        form.set("file", blob, `${kind}.png`);
        return api<{ url: string }>(`/api/projects/${id}/image`, { form });
      };
      if (processed) uploads.push(canvasToBlob(rasterToCanvas(processed)).then((b) => upload("processed", b)));
      const hexById = new Map(palette.map((c) => [c.id, c.hex]));
      const thumb = renderDesign(result.stones, (cid) => hexById.get(cid) ?? "#888888", config.canvas, 480 / Math.max(config.canvas.widthMm, config.canvas.heightMm));
      uploads.push(canvasToBlob(thumb).then((b) => upload("thumbnail", b)));
      await Promise.all(uploads).catch(() => toast.error("The design was saved, but its preview image could not be stored."));
      const generatedConfig: ProjectConfig = { ...config, generatedKey: generationKey(config, sizes, colors), generatedAt: new Date().toISOString(), wizardStep: 7 };
      await api(`/api/projects/${id}`, { method: "PATCH", json: { config: generatedConfig } });
      setConfig(generatedConfig);
      setStones(result.stones);
      setProject({ ...project, status: "COMPLETED" });
      setGen({ ...IDLE, warnings: result.warnings, diagnostics: result.diagnostics, seconds: (performance.now() - started) / 1000 });
      if (result.stones.length > 0) toast.success(`Placed ${result.stones.length.toLocaleString("en")} stones.`);
    } catch (e) {
      await api(`/api/projects/${id}`, { method: "PATCH", json: { status: activeCount > 0 ? "COMPLETED" : "DRAFT" } }).catch(() => {});
      setGen({ ...IDLE, error: (e as Error).message });
    }
  }

  if (lib.error) return <ErrorNote onRetry={lib.reload}>{lib.error}</ErrorNote>;
  if (!sizes || !colors || !settings) return <Spinner label="Loading design…" />;

  const props: StepProps = { project, config, update, sizes, colors, source, geometry, previewUrl: geometry ? previewUrl : null, reloadLibrary: lib.reload };
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-semibold tracking-tight">{project.name}</h1>
          <StatusBadge status={gen.running ? "PROCESSING" : project.status} />
        </div>
        <Link href="/projects" className="text-xs text-ink-soft underline underline-offset-2">All projects</Link>
      </div>

      <ol className="mb-6 flex gap-1 overflow-x-auto rounded-lg border border-line bg-surface p-1" aria-label="Steps">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const reachable = n <= firstBlocked;
          const done = n < step && !blockers[n];
          return (
            <li key={label} className="flex-1">
              <button type="button" disabled={!reachable} aria-current={step === n ? "step" : undefined} onClick={() => goTo(n)}
                className={clsx("flex w-full items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-left text-xs transition-colors", step === n ? "bg-ink text-white" : reachable ? "text-ink-soft hover:bg-sunken" : "cursor-not-allowed text-ink-faint/60")}>
                <span className={clsx("flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold", step === n ? "bg-white/20" : "bg-sunken")}>
                  {done ? <Check className="size-3" aria-label="Done" /> : n}
                </span>
                <span className="font-medium">{label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {saveError && <div className="mb-4"><ErrorNote>Changes could not be saved. {saveError}</ErrorNote></div>}

      {step === 1 && (
        <UploadStep {...props} onUploaded={(raster, url) => {
          setSource(raster);
          setProject({ ...project, originalImageUrl: url });
          update({ adjustments: { ...config.adjustments, crop: null, rotation: 0 }, imageAspect: adjustedAspect(raster.width, raster.height, { rotation: 0, crop: null }) });
        }} />
      )}
      {step === 2 && <CanvasStep {...props} />}
      {step === 3 && <SizesStep {...props} />}
      {step === 4 && <ColoursStep {...props} />}
      {step === 5 && <PlacementStep {...props} />}
      {step === 6 && <GenerateStep {...props} stones={stones} stale={stale} gen={gen} onGenerate={generate} />}
      {step === 7 && <ReviewStep {...props} stones={stones} stale={stale} inventory={inv.items ?? []} settings={settings} onRegenerate={() => goTo(6)} />}

      <div className="mt-6 flex items-center justify-between border-t border-line pt-4">
        <Button onClick={() => goTo(step - 1)} disabled={step === 1}>Back</Button>
        <div className="flex items-center gap-3">
          {blockers[step] && <span className="text-xs text-ink-faint">{blockers[step]}</span>}
          {step < 7 && <Button variant="primary" disabled={!!blockers[step] || gen.running} onClick={() => goTo(step + 1)}>Continue</Button>}
        </div>
      </div>
    </>
  );
}

export default function SetupPage() {
  return (
    <Suspense fallback={<Spinner label="Loading design…" />}>
      <WizardLoader />
    </Suspense>
  );
}
