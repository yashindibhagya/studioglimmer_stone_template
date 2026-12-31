"use client";
import { useEffect, useMemo, useRef } from "react";
import type { Stone, StoneColorDef } from "@/core/types";
import { drawStones } from "@/lib/render";

/** A static picture of the design at the canvas's true proportions. */
export function DesignPreview({
  stones, colors, canvas, maxHeight = 520, className,
}: { stones: readonly Stone[]; colors: readonly StoneColorDef[]; canvas: { widthMm: number; heightMm: number; canvasColor: string }; maxHeight?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const hexById = useMemo(() => new Map(colors.map((c) => [c.id, c.hex])), [colors]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const draw = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cssW = el.clientWidth;
      const scale = (cssW * dpr) / canvas.widthMm;
      el.width = Math.round(cssW * dpr);
      el.height = Math.round(canvas.heightMm * scale);
      const ctx = el.getContext("2d")!;
      ctx.fillStyle = canvas.canvasColor;
      ctx.fillRect(0, 0, el.width, el.height);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      drawStones(ctx, stones.filter((s) => s.active), (id) => hexById.get(id) ?? "#888888", scale);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => ro.disconnect();
  }, [stones, hexById, canvas.widthMm, canvas.heightMm, canvas.canvasColor]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label="Design preview"
      className={className}
      style={{ width: "100%", maxWidth: (maxHeight * canvas.widthMm) / canvas.heightMm, aspectRatio: `${canvas.widthMm} / ${canvas.heightMm}`, borderRadius: 6, boxShadow: "0 1px 3px rgb(0 0 0 / 0.2)" }}
    />
  );
}
