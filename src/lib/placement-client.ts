"use client";
import type { PlacementInput, PlacementProgress, PlacementResult } from "@/core/placement/engine";
import type { ImageAdjustments, Raster } from "@/core/types";
import type { GenerateRequest, WorkerMessage } from "@/workers/placement.worker";

export interface GenerateArgs {
  /** Image after rotation and crop. */
  geometry: Raster | null;
  analysis: { width: number; height: number };
  adjustments: ImageAdjustments;
  input: Omit<PlacementInput, "raster">;
}

/** Generates a design in a Web Worker. Rejects with a readable message if anything fails. */
export function runPlacement(args: GenerateArgs, onProgress: (p: PlacementProgress) => void): Promise<{ result: PlacementResult; processed: Raster | null }> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("../workers/placement.worker.ts", import.meta.url), { type: "module" });
    } catch {
      reject(new Error("Your browser could not start the background calculation."));
      return;
    }
    worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
      const m = e.data;
      if (m.type === "progress") onProgress({ stage: m.stage, fraction: m.fraction });
      else {
        worker.terminate();
        if (m.type === "error") reject(new Error(m.message));
        else resolve({ result: m.result, processed: m.processed ? { width: m.processed.width, height: m.processed.height, data: new Uint8ClampedArray(m.processed.buffer) } : null });
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || "The design could not be generated."));
    };
    // Send a copy so the caller keeps its image for the next run.
    const copy = args.geometry ? args.geometry.data.slice().buffer : null;
    const request: GenerateRequest = {
      raster: args.geometry && copy ? { width: args.geometry.width, height: args.geometry.height, buffer: copy } : null,
      analysis: args.analysis,
      adjustments: args.adjustments,
      input: args.input,
    };
    worker.postMessage(request, copy ? [copy] : []);
  });
}
