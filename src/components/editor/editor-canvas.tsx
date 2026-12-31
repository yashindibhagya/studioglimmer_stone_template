"use client";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from "react";
import { buildIndex } from "@/core/placement/validate";
import type { CanvasConfig, Rect, Stone, StoneSizeDef } from "@/core/types";
import { roundMm } from "@/core/units";
import { findConflicts, type Rules } from "@/lib/editor-actions";
import type { EditorOps } from "@/lib/editor-ops";
import { useEditor } from "@/lib/editor-store";
import { drawStones } from "@/lib/render";

export interface EditorCanvasHandle {
  zoomBy: (factor: number) => void;
  fit: () => void;
}

interface Props {
  canvas: CanvasConfig;
  area: Rect;
  hexOf: (colorId: string) => string;
  getSize: (id: string) => StoneSizeDef | undefined;
  rules: Rules;
  ops: EditorOps;
  /** Stones breaking a rule, highlighted when the warnings layer is on. */
  flagged: ReadonlySet<number>;
  reference: CanvasImageSource | null;
  outline: CanvasImageSource | null;
  imageRect: Rect | null;
  onCursor: (mm: { x: number; y: number } | null) => void;
  onZoom: (pxPerMm: number) => void;
}

type Drag =
  | { kind: "pan"; sx: number; sy: number; tx: number; ty: number }
  | { kind: "pending-move" | "move"; sx: number; sy: number; mx: number; my: number; dx: number; dy: number; stones: Stone[]; valid: boolean }
  | { kind: "marquee"; x0: number; y0: number; x1: number; y1: number; additive: boolean };

const RULER = 22;
const MIN_SCALE = 0.3;
const MAX_SCALE = 80;
const TICK_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500];
const ACCENT = "#e0457b";

export const EditorCanvas = forwardRef<EditorCanvasHandle, Props>(function EditorCanvas(
  { canvas, area, hexOf, getSize, rules, ops, flagged, reference, outline, imageRect, onCursor, onZoom },
  handle,
) {
  const wrap = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const view = useRef({ scale: 2, tx: 0, ty: 0, w: 0, h: 0, fitted: false });
  const drag = useRef<Drag | null>(null);
  const hover = useRef<{ x: number; y: number } | null>(null);
  const spaceDown = useRef(false);
  const frame = useRef({ base: false, overlay: false, id: 0 });

  const stones = useEditor((s) => s.stones);
  const selection = useEditor((s) => s.selection);
  const tool = useEditor((s) => s.tool);
  const layers = useEditor((s) => s.layers);
  const referenceOpacity = useEditor((s) => s.referenceOpacity);
  const hiddenColors = useEditor((s) => s.hiddenColors);
  const hiddenSizes = useEditor((s) => s.hiddenSizes);
  const brush = useEditor((s) => s.brush);

  const visible = useMemo(() => stones.filter((s) => s.active && !hiddenColors.has(s.colorId) && !hiddenSizes.has(s.sizeId)), [stones, hiddenColors, hiddenSizes]);
  const index = useMemo(() => buildIndex(visible), [visible]);
  const selectedStones = useMemo(() => (selection.size ? visible.filter((s) => selection.has(s.id)) : []), [visible, selection]);

  // Everything the draw functions read lives in a ref, so they never go stale between renders.
  const live = useRef({ visible, index, selectedStones, selection, tool, layers, referenceOpacity, brush, flagged, reference, outline, imageRect, canvas, area, hexOf, getSize, rules, ops });
  useLayoutEffect(() => {
    live.current = { visible, index, selectedStones, selection, tool, layers, referenceOpacity, brush, flagged, reference, outline, imageRect, canvas, area, hexOf, getSize, rules, ops };
  });

  const toMm = (cx: number, cy: number) => ({ x: (cx - view.current.tx) / view.current.scale, y: (cy - view.current.ty) / view.current.scale });

  // ---- Drawing -------------------------------------------------------------
  const drawBase = useCallback(() => {
    const el = baseRef.current;
    if (!el) return;
    const L = live.current, v = view.current;
    const dpr = window.devicePixelRatio || 1;
    const ctx = el.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#e6e3dc";
    ctx.fillRect(0, 0, v.w, v.h);
    ctx.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * v.tx, dpr * v.ty);
    const { widthMm: W, heightMm: H } = L.canvas;
    ctx.shadowColor = "rgba(0,0,0,0.25)";
    ctx.shadowBlur = 12 * dpr;
    ctx.shadowOffsetY = 2 * dpr;
    ctx.fillStyle = L.canvas.canvasColor;
    ctx.fillRect(0, 0, W, H);
    ctx.shadowColor = "transparent";
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    if (L.imageRect) {
      const r = L.imageRect;
      if (L.layers.reference && L.reference) {
        ctx.globalAlpha = L.referenceOpacity;
        ctx.drawImage(L.reference, r.x, r.y, r.w, r.h);
        ctx.globalAlpha = 1;
      }
      if (L.layers.outline && L.outline) ctx.drawImage(L.outline, r.x, r.y, r.w, r.h);
    }
    if (L.layers.grid) {
      const light = "rgba(128,128,128,0.35)", strong = "rgba(128,128,128,0.6)";
      const drawGrid = (step: number, style: string) => {
        ctx.beginPath();
        for (let x = step; x < W; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
        for (let y = step; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
        ctx.lineWidth = 1 / v.scale;
        ctx.strokeStyle = style;
        ctx.stroke();
      };
      if (v.scale >= 6) drawGrid(1, "rgba(128,128,128,0.18)");
      drawGrid(10, light);
      drawGrid(50, strong);
    }
    ctx.restore();
    // Printable area
    ctx.setLineDash([4 / v.scale, 3 / v.scale]);
    ctx.lineWidth = 1 / v.scale;
    ctx.strokeStyle = "rgba(168,97,109,0.9)";
    ctx.strokeRect(L.area.x, L.area.y, L.area.w, L.area.h);
    ctx.setLineDash([]);

    if (L.layers.stones) {
      // Only stones in view are drawn; the spatial index finds them without scanning the whole design.
      const d = drag.current;
      const moving = d && d.kind === "move" ? new Set(d.stones.map((s) => s.id)) : null;
      const a = toMm(0, 0), b = toMm(v.w, v.h);
      const pad = L.index.maxDiameter;
      let list: Stone[];
      if (a.x <= 0 && a.y <= 0 && b.x >= W && b.y >= H) list = moving ? L.visible.filter((s) => !moving.has(s.id)) : L.visible;
      else {
        list = [];
        L.index.forEachInBox(a.x - pad, a.y - pad, b.x + pad, b.y + pad, (s) => { if (!moving || !moving.has(s.id)) list.push(s); });
      }
      drawStones(ctx, list, L.hexOf, v.scale * dpr);
      if (L.layers.issues && L.flagged.size) {
        ctx.beginPath();
        for (const s of list) {
          if (!L.flagged.has(s.id)) continue;
          ctx.moveTo(s.x + s.d / 2 + 0.25, s.y);
          ctx.arc(s.x, s.y, s.d / 2 + 0.25, 0, Math.PI * 2);
        }
        ctx.lineWidth = Math.max(1.5 / v.scale, 0.2);
        ctx.strokeStyle = "#ff3b30";
        ctx.stroke();
      }
    }
  }, []);

  const drawOverlay = useCallback(() => {
    const el = overlayRef.current;
    if (!el) return;
    const L = live.current, v = view.current, d = drag.current;
    const dpr = window.devicePixelRatio || 1;
    const ctx = el.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, v.w, v.h);
    ctx.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * v.tx, dpr * v.ty);
    const ring = (list: readonly Stone[], dx: number, dy: number, color: string) => {
      ctx.beginPath();
      for (const s of list) {
        const r = s.d / 2 + 1.5 / v.scale;
        ctx.moveTo(s.x + dx + r, s.y + dy);
        ctx.arc(s.x + dx, s.y + dy, r, 0, Math.PI * 2);
      }
      ctx.lineWidth = 3 / v.scale;
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.stroke();
      ctx.lineWidth = 1.5 / v.scale;
      ctx.strokeStyle = color;
      ctx.stroke();
    };
    if (d && d.kind === "move") {
      ctx.globalAlpha = 0.9;
      drawStones(ctx, d.stones, L.hexOf, v.scale * dpr, { dx: d.dx, dy: d.dy });
      ctx.globalAlpha = 1;
      ring(d.stones, d.dx, d.dy, d.valid ? ACCENT : "#ff3b30");
    } else if (L.selectedStones.length) {
      ring(L.selectedStones, 0, 0, ACCENT);
    }
    if (d && d.kind === "marquee") {
      const x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1), w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
      ctx.fillStyle = "rgba(224,69,123,0.12)";
      ctx.fillRect(x, y, w, h);
      ctx.lineWidth = 1 / v.scale;
      ctx.strokeStyle = ACCENT;
      ctx.strokeRect(x, y, w, h);
    }
    // Ghost of the stone about to be added, red when it would break a rule.
    if (L.tool === "add" && hover.current && !d) {
      const size = L.getSize(L.brush.sizeId);
      if (size) {
        const ghost: Stone = { id: -1, x: roundMm(hover.current.x), y: roundMm(hover.current.y), d: size.diameterMm, sizeId: size.id, colorId: L.brush.colorId, rotation: 0, active: true };
        const ok = !L.rules.enforce || findConflicts([ghost], L.rules).size === 0;
        ctx.globalAlpha = 0.75;
        drawStones(ctx, [ghost], L.hexOf, v.scale * dpr);
        ctx.globalAlpha = 1;
        ring([ghost], 0, 0, ok ? "#2f7d5b" : "#ff3b30");
      }
    }

    // Rulers, in screen space.
    if (L.layers.rulers) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#f6f5f2";
      ctx.fillRect(0, 0, v.w, RULER);
      ctx.fillRect(0, 0, RULER, v.h);
      ctx.strokeStyle = "#cfcbc2";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, RULER + 0.5); ctx.lineTo(v.w, RULER + 0.5);
      ctx.moveTo(RULER + 0.5, 0); ctx.lineTo(RULER + 0.5, v.h);
      ctx.stroke();
      const major = TICK_STEPS.find((s) => s * v.scale >= 56) ?? 1000;
      const minor = major / (major === 2 || major === 20 || major === 200 ? 4 : 5);
      ctx.fillStyle = "#55524c";
      ctx.strokeStyle = "#8b877f";
      ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
      ctx.textBaseline = "top";
      ctx.beginPath();
      const a = toMm(RULER, RULER), b = toMm(v.w, v.h);
      for (let m = Math.ceil(a.x / minor) * minor; m <= b.x; m += minor) {
        const x = Math.round(m * v.scale + v.tx) + 0.5;
        const isMajor = Math.abs(m / major - Math.round(m / major)) < 1e-6;
        ctx.moveTo(x, RULER); ctx.lineTo(x, RULER - (isMajor ? 9 : 4));
        if (isMajor) ctx.fillText(String(Math.round(m)), x + 3, 3);
      }
      for (let m = Math.ceil(a.y / minor) * minor; m <= b.y; m += minor) {
        const y = Math.round(m * v.scale + v.ty) + 0.5;
        const isMajor = Math.abs(m / major - Math.round(m / major)) < 1e-6;
        ctx.moveTo(RULER, y); ctx.lineTo(RULER - (isMajor ? 9 : 4), y);
        if (isMajor) {
          ctx.save();
          ctx.translate(3, y + 3);
          ctx.rotate(-Math.PI / 2);
          ctx.textAlign = "right";
          ctx.fillText(String(Math.round(m)), 0, 0);
          ctx.restore();
        }
      }
      ctx.stroke();
      // Cursor position markers
      if (hover.current) {
        ctx.strokeStyle = ACCENT;
        ctx.beginPath();
        const hx = Math.round(hover.current.x * v.scale + v.tx) + 0.5, hy = Math.round(hover.current.y * v.scale + v.ty) + 0.5;
        ctx.moveTo(hx, 0); ctx.lineTo(hx, RULER);
        ctx.moveTo(0, hy); ctx.lineTo(RULER, hy);
        ctx.stroke();
      }
      ctx.fillStyle = "#f6f5f2";
      ctx.fillRect(0, 0, RULER, RULER);
      ctx.fillStyle = "#8b877f";
      ctx.fillText("mm", 3, 6);
    }
  }, []);

  const schedule = useCallback((base: boolean) => {
    const f = frame.current;
    f.base ||= base;
    f.overlay = true;
    if (f.id) return;
    f.id = requestAnimationFrame(() => {
      f.id = 0;
      if (f.base) drawBase();
      drawOverlay();
      f.base = f.overlay = false;
    });
  }, [drawBase, drawOverlay]);

  const fit = useCallback(() => {
    const v = view.current;
    if (!v.w || !v.h) return;
    const pad = 36;
    const scale = Math.max(MIN_SCALE, Math.min((v.w - RULER - pad * 2) / canvas.widthMm, (v.h - RULER - pad * 2) / canvas.heightMm));
    v.scale = scale;
    v.tx = RULER + (v.w - RULER - canvas.widthMm * scale) / 2;
    v.ty = RULER + (v.h - RULER - canvas.heightMm * scale) / 2;
    v.fitted = true;
    onZoom(scale);
    schedule(true);
  }, [canvas.widthMm, canvas.heightMm, onZoom, schedule]);

  const zoomAt = useCallback((cx: number, cy: number, factor: number) => {
    const v = view.current;
    const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, v.scale * factor));
    const k = scale / v.scale;
    v.tx = cx - (cx - v.tx) * k;
    v.ty = cy - (cy - v.ty) * k;
    v.scale = scale;
    onZoom(scale);
    schedule(true);
  }, [onZoom, schedule]);

  useImperativeHandle(handle, () => ({ zoomBy: (f) => zoomAt(view.current.w / 2, view.current.h / 2, f), fit }), [zoomAt, fit]);

  // ---- Size, wheel, keyboard ----------------------------------------------
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const v = view.current;
      // A resize can still be reported while the editor is closing, after the canvases are gone.
      const base = baseRef.current, overlay = overlayRef.current;
      if (!base || !overlay) return;
      v.w = el.clientWidth;
      v.h = el.clientHeight;
      for (const c of [base, overlay]) {
        c.width = Math.round(v.w * dpr);
        c.height = Math.round(v.h * dpr);
      }
      if (!v.fitted) fit();
      else schedule(true);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.01));
      else {
        view.current.tx -= e.deltaX;
        view.current.ty -= e.deltaY;
        schedule(true);
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    const key = (e: KeyboardEvent) => {
      if (e.code !== "Space" || (e.target as HTMLElement).closest("input, select, textarea, button")) return;
      spaceDown.current = e.type === "keydown";
      if (e.type === "keydown") e.preventDefault();
      el.style.cursor = spaceDown.current ? "grab" : "";
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    const pendingFrame = frame.current;
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      cancelAnimationFrame(pendingFrame.id);
      pendingFrame.id = 0;
    };
  }, [fit, schedule, zoomAt]);

  // Redraw when data changes.
  useEffect(() => schedule(true), [schedule, visible, layers, referenceOpacity, flagged, reference, outline, imageRect, canvas, area, hexOf]);
  useEffect(() => schedule(false), [schedule, selection, tool, brush]);

  // ---- Pointer -------------------------------------------------------------
  const point = (e: React.PointerEvent) => {
    const r = wrap.current!.getBoundingClientRect();
    return { cx: e.clientX - r.left, cy: e.clientY - r.top };
  };

  function onPointerDown(e: React.PointerEvent) {
    const { cx, cy } = point(e);
    const mm = toMm(cx, cy);
    const L = live.current, st = useEditor.getState();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    if (e.button === 1 || e.button === 2 || spaceDown.current || L.tool === "pan") {
      drag.current = { kind: "pan", sx: cx, sy: cy, tx: view.current.tx, ty: view.current.ty };
      return;
    }
    const hit = L.index.hitTest(mm.x, mm.y, 3 / view.current.scale);
    switch (L.tool) {
      case "add":
        L.ops.addAt(mm.x, mm.y);
        return;
      case "delete":
        if (hit) L.ops.deleteOne(hit);
        return;
      case "paint":
        if (hit) L.ops.recolor(st.selection.has(hit.id) ? L.ops.selected() : [hit], st.brush.colorId);
        return;
      case "resize":
        if (hit) L.ops.resize(st.selection.has(hit.id) ? L.ops.selected() : [hit], st.brush.sizeId);
        return;
    }
    if (hit) {
      let sel = st.selection;
      if (e.shiftKey) {
        const next = new Set(sel);
        if (next.has(hit.id)) next.delete(hit.id);
        else next.add(hit.id);
        st.setSelection(next);
        return;
      }
      if (!sel.has(hit.id)) {
        sel = new Set([hit.id]);
        st.setSelection(sel);
      }
      const moving = L.visible.filter((s) => sel.has(s.id));
      drag.current = { kind: "pending-move", sx: cx, sy: cy, mx: mm.x, my: mm.y, dx: 0, dy: 0, stones: moving, valid: true };
    } else if (L.tool === "select") {
      if (!e.shiftKey) st.setSelection([]);
      drag.current = { kind: "marquee", x0: mm.x, y0: mm.y, x1: mm.x, y1: mm.y, additive: e.shiftKey };
    } else if (!e.shiftKey) {
      st.setSelection([]);
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    const { cx, cy } = point(e);
    const mm = toMm(cx, cy);
    hover.current = mm;
    onCursor(mm);
    const d = drag.current;
    if (!d) return schedule(false);
    if (d.kind === "pan") {
      view.current.tx = d.tx + cx - d.sx;
      view.current.ty = d.ty + cy - d.sy;
      return schedule(true);
    }
    if (d.kind === "marquee") {
      d.x1 = mm.x;
      d.y1 = mm.y;
      return schedule(false);
    }
    const started = d.kind === "move" || Math.hypot(cx - d.sx, cy - d.sy) > 3;
    if (!started) return;
    const first = d.kind === "pending-move";
    d.kind = "move";
    d.dx = roundMm(mm.x - d.mx);
    d.dy = roundMm(mm.y - d.my);
    const L = live.current;
    // Live validity feedback, skipped for very large selections to keep dragging smooth.
    d.valid = !L.rules.enforce || d.stones.length > 2000 || findConflicts(d.stones.map((s) => ({ ...s, x: s.x + d.dx, y: s.y + d.dy })), L.rules).size === 0;
    schedule(first); // the base is redrawn once, without the stones being dragged
  }

  function onPointerUp(e: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const L = live.current, st = useEditor.getState();
    if (d.kind === "move") {
      L.ops.moveSelection(d.dx, d.dy);
      schedule(true);
    } else if (d.kind === "marquee") {
      const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      if ((x1 - x0) * view.current.scale > 3 || (y1 - y0) * view.current.scale > 3) {
        const ids = d.additive ? new Set(st.selection) : new Set<number>();
        L.index.forEachInBox(x0, y0, x1, y1, (s) => void ids.add(s.id));
        st.setSelection(ids);
      }
      schedule(false);
    } else schedule(false);
    void e;
  }

  const cursor = tool === "pan" ? "grab" : tool === "add" ? "copy" : tool === "select" ? "default" : tool === "move" ? "move" : "crosshair";
  return (
    <div ref={wrap} className="relative size-full touch-none select-none overflow-hidden" style={{ cursor }} onContextMenu={(e) => e.preventDefault()}>
      <canvas ref={baseRef} className="absolute inset-0 size-full" />
      <canvas
        ref={overlayRef}
        className="absolute inset-0 size-full"
        role="application"
        aria-label="Design canvas. Use the tools on the left to select, move, add and delete stones."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => { hover.current = null; onCursor(null); schedule(false); }}
      />
    </div>
  );
});
