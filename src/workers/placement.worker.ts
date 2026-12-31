/// <reference lib="webworker" />
/**
 * Runs image preparation and the placement engine off the main thread,
 * so the interface stays responsive while thousands of stones are calculated.
 */
import { applyTone, resize } from "@/core/image/ops";
import { generatePlacement, type PlacementInput, type PlacementResult } from "@/core/placement/engine";
import type { ImageAdjustments } from "@/core/types";

export interface GenerateRequest {
  /** Image after rotation and cropping, before tonal adjustments. Null for manual mode. */
  raster: { width: number; height: number; buffer: ArrayBuffer } | null;
  /** Size to analyse the image at. */
  analysis: { width: number; height: number };
  adjustments: ImageAdjustments;
  input: Omit<PlacementInput, "raster">;
}

export type WorkerMessage =
  | { type: "progress"; stage: string; fraction: number }
  | { type: "done"; result: PlacementResult; processed: { width: number; height: number; buffer: ArrayBuffer } | null }
  | { type: "error"; message: string };

const post = (m: WorkerMessage, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, transfer);

self.onmessage = (e: MessageEvent<GenerateRequest>) => {
  try {
    const { raster, analysis, adjustments, input } = e.data;
    let prepared = null;
    if (raster) {
      post({ type: "progress", stage: "Preparing image", fraction: 0.02 });
      const source = { width: raster.width, height: raster.height, data: new Uint8ClampedArray(raster.buffer) };
      prepared = applyTone(resize(source, analysis.width, analysis.height), adjustments);
    }
    const result = generatePlacement({ ...input, raster: prepared }, (p) => post({ type: "progress", ...p }));
    const buffer = prepared ? (prepared.data.buffer as ArrayBuffer) : null;
    post({ type: "done", result, processed: prepared && buffer ? { width: prepared.width, height: prepared.height, buffer } : null }, buffer ? [buffer] : []);
  } catch (err) {
    post({ type: "error", message: err instanceof Error ? err.message : "The design could not be generated." });
  }
};
