/**
 * The placement engine: prepared image + physical canvas + stone library → individual stones.
 * It has no UI or browser dependencies, so the same code serves generation, recalculation,
 * the editor and the tests.
 */
import { SpatialIndex } from "../spatial";
import type { PlacementSettings, Raster, Rect, SizeRule, Stone, StoneColorDef, StoneSizeDef } from "../types";
import { PixelMapper, printableArea, roundMm, validateCanvas } from "../units";
import { analyseImage, EMPTY, sampleDisc, spaceAt, type Analysis } from "./analysis";
import { findThinFeatures, type ThinFeatures } from "./centreline";
import { ClearanceTable } from "./clearance";
import { smoothChain, traceChains, walkPolyline, type Chain } from "./outline";
import { placePortrait, PortraitLimitError } from "./portrait";

export interface PlacementInput {
  /** Prepared image. Not needed for manual mode. */
  raster: Raster | null;
  canvas: { widthMm: number; heightMm: number; marginMm: number };
  /** Where the image sits on the canvas, in millimetres. */
  imageRect: Rect;
  sizes: StoneSizeDef[];
  palette: StoneColorDef[];
  settings: PlacementSettings;
}

export interface PlacementProgress {
  stage: string;
  fraction: number;
}

export interface PlacementDiagnostics {
  candidates: number;
  rejectedCoverage: number;
  rejectedSpace: number;
  rejectedCollision: number;
  removedIsolated: number;
  /** Stones placed along the centre of thin strokes. */
  lineStones: number;
}

export interface PlacementResult {
  stones: Stone[];
  /** The size rules that were actually applied (suggestions in automatic and hybrid mode). */
  sizeRules: SizeRule[];
  warnings: string[];
  diagnostics: PlacementDiagnostics;
}

export const MAX_STONES = 250_000;

export class PlacementError extends Error {}

/** The engine's own suggestion: the smallest size goes anywhere and traces edges; larger sizes need room. */
export function suggestSizeRules(sizes: readonly StoneSizeDef[]): SizeRule[] {
  const asc = [...sizes].sort((a, b) => a.diameterMm - b.diameterMm);
  return asc.map((s, i) => ({
    sizeId: s.id,
    enabled: true,
    minSpaceMm: i === 0 ? 0 : roundMm(s.diameterMm / 2),
    useForEdges: i === 0,
  }));
}

/** Automatic mode ignores stored rules; manual and hybrid apply them, falling back to suggestions. */
export function resolveSizeRules(sizes: readonly StoneSizeDef[], settings: Pick<PlacementSettings, "sizeMode" | "sizeRules">): SizeRule[] {
  const suggested = suggestSizeRules(sizes);
  if (settings.sizeMode === "auto") return suggested;
  const stored = new Map(settings.sizeRules.map((r) => [r.sizeId, r]));
  return suggested.map((s) => stored.get(s.sizeId) ?? s);
}

interface Lattice {
  hex: boolean;
  pitch: number;
}

function forEachLatticePoint(domain: Rect, d: number, lat: Lattice, visit: (x: number, y: number) => void): void {
  const { pitch } = lat;
  const rowH = lat.hex ? (pitch * Math.sqrt(3)) / 2 : pitch;
  if (domain.w < d || domain.h < d) return;
  const cols = Math.floor((domain.w - d) / pitch) + 1;
  const rows = Math.floor((domain.h - d) / rowH) + 1;
  // Centre the lattice so the leftover margin is equal on both sides.
  const x0 = domain.x + (domain.w - (cols - 1) * pitch) / 2;
  const y0 = domain.y + (domain.h - (rows - 1) * rowH) / 2;
  const right = domain.x + domain.w - d / 2 + 1e-9;
  const bottom = domain.y + domain.h - d / 2 + 1e-9;
  for (let r = 0; r < rows; r++) {
    const y = y0 + r * rowH;
    if (y > bottom) break;
    const off = lat.hex && r % 2 === 1 ? pitch / 2 : 0;
    for (let c = 0; c < cols; c++) {
      const x = x0 + c * pitch + off;
      if (x > right) break;
      visit(x, y);
    }
  }
}

function intersect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
}

export function generatePlacement(input: PlacementInput, onProgress: (p: PlacementProgress) => void = () => {}): PlacementResult {
  const { settings, canvas } = input;
  const diagnostics: PlacementDiagnostics = { candidates: 0, rejectedCoverage: 0, rejectedSpace: 0, rejectedCollision: 0, removedIsolated: 0, lineStones: 0 };
  const warnings: string[] = [];

  const canvasErrors = validateCanvas(canvas);
  if (canvasErrors.length) throw new PlacementError(canvasErrors.join(" "));
  const sizes = input.sizes.filter((s) => Number.isFinite(s.diameterMm) && s.diameterMm > 0);
  if (sizes.length === 0) throw new PlacementError("Select at least one stone size.");
  if (input.palette.length === 0) throw new PlacementError("Select at least one stone colour.");
  if (!(settings.density >= 0.05 && settings.density <= 1)) throw new PlacementError("Density must be between 5% and 100%.");

  const rules = resolveSizeRules(sizes, settings);
  if (settings.mode === "manual") return { stones: [], sizeRules: rules, warnings, diagnostics };
  if (!input.raster) throw new PlacementError("Upload an image before generating a design.");
  const raster = input.raster;
  if (raster.width < 2 || raster.height < 2 || raster.data.length !== raster.width * raster.height * 4) {
    throw new PlacementError("The image could not be read.");
  }

  const asc = [...sizes].sort((a, b) => a.diameterMm - b.diameterMm);
  const byId = new Map(sizes.map((s) => [s.id, s]));
  const primary = (settings.primarySizeId && byId.get(settings.primarySizeId)) || asc[Math.floor((asc.length - 1) / 2)];
  const outlineSize = (settings.outlineSizeId && byId.get(settings.outlineSizeId)) || asc[0];

  // Which sizes this run uses, and in which role.
  let fillSizes: StoneSizeDef[] = [];
  let edgeSize: StoneSizeDef | null = null;
  const ruleById = new Map(rules.map((r) => [r.sizeId, r]));
  switch (settings.mode) {
    case "grid":
    case "honeycomb":
      fillSizes = [primary];
      break;
    case "outline":
      edgeSize = outlineSize;
      break;
    case "detail":
      edgeSize = outlineSize;
      fillSizes = [primary];
      break;
    case "portrait": {
      const enabled = asc.filter((s) => ruleById.get(s.id)?.enabled !== false);
      if (enabled.length === 0) throw new PlacementError("Every stone size is switched off in the size rules.");
      fillSizes = enabled;
      break;
    }
    case "mixed": {
      const enabled = asc.filter((s) => ruleById.get(s.id)?.enabled !== false);
      if (enabled.length === 0) throw new PlacementError("Every stone size is switched off in the size rules.");
      fillSizes = [...enabled].reverse(); // largest first, so big stones claim open areas
      if (settings.outlineFirst) edgeSize = enabled.find((s) => ruleById.get(s.id)?.useForEdges) ?? null;
      break;
    }
  }
  const used = [...new Set([...fillSizes, ...(edgeSize ? [edgeSize] : [])])];
  const smallest = Math.min(...used.map((s) => s.diameterMm));

  const area = printableArea(canvas);
  const domain = intersect(input.imageRect, area);
  if (domain.w < smallest || domain.h < smallest) throw new PlacementError("The printable area is smaller than a single stone.");

  const clearance = new ClearanceTable(sizes, settings);
  const pitchOf = (s: StoneSizeDef) => s.diameterMm + clearance.gap(s.id, s.id);
  // Coordinates are rounded to a micrometre. Diagonal neighbours get this much extra pitch so
  // rounding can never bring two stones closer than the clearance.
  const ROUNDING_PAD = 0.003;
  const estimate = (domain.w * domain.h) / Math.pow(Math.min(...used.map(pitchOf)) / Math.sqrt(settings.density), 2);
  if (estimate > MAX_STONES * 1.6) {
    throw new PlacementError(
      `This canvas would need roughly ${Math.round(estimate).toLocaleString("en")} stones. Use larger stones, a lower density or a smaller canvas.`,
    );
  }

  const mapper = new PixelMapper(raster.width, raster.height, input.imageRect);
  if (settings.mode === "portrait") {
    let placed: Stone[];
    try {
      placed = placePortrait({
        raster, mapper, domain, area, sizes: fillSizes, palette: input.palette, clearance, settings, maxStones: MAX_STONES,
        onProgress: (stage, fraction) => onProgress({ stage, fraction }),
      });
    } catch (e) {
      if (e instanceof PortraitLimitError) throw new PlacementError(`The design exceeds ${MAX_STONES.toLocaleString("en")} stones. Use larger stones or a lower density.`);
      throw e;
    }
    placed.sort((a, b) => a.y - b.y || a.x - b.x);
    placed.forEach((s, i) => (s.id = i + 1));
    if (placed.length === 0) warnings.push("No stones were placed. The image may be too dark or fully transparent. Try a higher tone balance, or switch on “Stones on the dark areas”.");
    onProgress({ stage: "Done", fraction: 1 });
    return { stones: placed, sizeRules: rules, warnings, diagnostics };
  }
  onProgress({ stage: "Analysing image", fraction: 0.05 });
  const analysis: Analysis = analyseImage(raster, mapper, input.palette, {
    maxColors: settings.maxColors,
    skipColorIds: settings.skipColorIds,
    detailSensitivity: settings.detailSensitivity,
    smallestDiameterMm: smallest,
  });

  const skipIds = new Set(settings.skipColorIds);
  const skipLabel = analysis.palette.map((c) => skipIds.has(c.id));
  const maxD = Math.max(...used.map((s) => s.diameterMm));
  const index = new SpatialIndex<Stone>(maxD + Math.max(0, clearance.maxGap));
  const stones: Stone[] = [];
  const counts = new Uint16Array(256);
  const eps = 1e-6;

  /**
   * Validates one candidate position and places the stone if every rule passes.
   * `gapFill` candidates are tried in bulk on a fine grid, so the cheap collision test runs
   * first and their rejections are left out of the diagnostics.
   */
  const tryPlace = (xRaw: number, yRaw: number, size: StoneSizeDef, role: "fill" | "edge", minSpaceMm: number, gapFill = false): boolean => {
    const x = roundMm(xRaw), y = roundMm(yRaw);
    const d = size.diameterMm, r = d / 2;
    // Physical boundary: the whole stone must stay inside the printable area.
    if (x - r < area.x - eps || y - r < area.y - eps || x + r > area.x + area.w + eps || y + r > area.y + area.h + eps) return false;
    const collides = () => index.collides(x, y, d, (o) => clearance.gap(size.id, o.sizeId), clearance.maxGap);
    if (gapFill && collides()) return false;
    if (!gapFill) diagnostics.candidates++;
    if (minSpaceMm > 0 && spaceAt(analysis, x, y) < minSpaceMm) {
      if (!gapFill) diagnostics.rejectedSpace++;
      return false;
    }
    const sample = sampleDisc(analysis, x, y, r, counts, true);
    const needed = role === "edge" ? Math.min(0.25, settings.coverageThreshold) : settings.coverageThreshold;
    if (sample.label === EMPTY || sample.coverage < needed) {
      if (!gapFill) diagnostics.rejectedCoverage++;
      return false;
    }
    // A large stone must not straddle two colours.
    if (minSpaceMm > 0 && sample.purity < 0.6) {
      if (!gapFill) diagnostics.rejectedSpace++;
      return false;
    }
    if (!gapFill && collides()) {
      diagnostics.rejectedCollision++;
      return false;
    }
    if (stones.length >= MAX_STONES) throw new PlacementError(`The design exceeds ${MAX_STONES.toLocaleString("en")} stones. Use larger stones or a lower density.`);
    const stone: Stone = { id: 0, x, y, d, sizeId: size.id, colorId: analysis.palette[sample.label].id, rotation: 0, active: true };
    stones.push(stone);
    index.insert(stone);
    return true;
  };

  const place = (x: number, y: number, size: StoneSizeDef, colorId: string): void => {
    if (stones.length >= MAX_STONES) throw new PlacementError(`The design exceeds ${MAX_STONES.toLocaleString("en")} stones. Use larger stones or a lower density.`);
    const stone: Stone = { id: 0, x, y, d: size.diameterMm, sizeId: size.id, colorId, rotation: 0, active: true };
    stones.push(stone);
    index.insert(stone);
  };
  const fits = (x: number, y: number, size: StoneSizeDef): boolean => {
    const r = size.diameterMm / 2;
    if (x - r < area.x - eps || y - r < area.y - eps || x + r > area.x + area.w + eps || y + r > area.y + area.h + eps) return false;
    return !index.collides(x, y, size.diameterMm, (o) => clearance.gap(size.id, o.sizeId), clearance.maxGap);
  };

  /**
   * Strings stones of one size and colour along a line. Wherever part of the line is already
   * taken by other stones, each free stretch in between is filled on its own, with the stones
   * spread evenly from one end of the stretch to the other. That keeps rows tight where
   * strokes join and makes a row end exactly where its stroke ends.
   */
  const FINE = 0.1; // mm between trial positions along a line
  const stringStones = (raw: Chain, size: StoneSizeDef, colorId: string): number => {
    const px = mapper.pxPerMm;
    const chain = smoothChain(raw, Math.round(settings.edgeSmoothing * size.diameterMm * px));
    const xs: number[] = [], ys: number[] = [];
    for (let k = 0; k < chain.length / 2; k++) {
      const x = mapper.pxToMmX(chain[k * 2]), y = mapper.pxToMmY(chain[k * 2 + 1]);
      if (k > 0) {
        const lx = xs[xs.length - 1], ly = ys[ys.length - 1];
        const parts = Math.ceil(Math.hypot(x - lx, y - ly) / FINE);
        for (let t = 1; t < parts; t++) { xs.push(lx + ((x - lx) * t) / parts); ys.push(ly + ((y - ly) * t) / parts); }
      }
      xs.push(x); ys.push(y);
    }
    const n = xs.length;
    const base = pitchOf(size) / Math.sqrt(settings.density) + ROUNDING_PAD;
    const dist = (i: number, j: number) => Math.hypot(xs[i] - xs[j], ys[i] - ys[j]);
    const free = new Uint8Array(n);
    for (let k = 0; k < n; k++) free[k] = fits(roundMm(xs[k]), roundMm(ys[k]), size) ? 1 : 0;
    // A closed loop that is free all the way round: stop short of the start, so the last
    // stone does not land on the first.
    let end = n - 1;
    if (n > 2 && dist(0, n - 1) < base && free.every((v) => v === 1)) while (end > 0 && dist(0, end) < base) end--;
    let placed = 0;
    for (let a0 = 0; a0 <= end; ) {
      if (!free[a0]) { a0++; continue; }
      let b0 = a0;
      while (b0 < end && free[b0 + 1]) b0++;
      // How many stones fit on this stretch at the normal pitch, and how much is left over?
      let count = 0, last = a0;
      for (let k = a0 + 1; k <= b0; k++) if (dist(k, last) >= base) { count++; last = k; }
      const rest = dist(b0, last);
      let step = base, start = a0;
      if (count > 0 && rest / count <= 0.35 * base) step = base + rest / count; // stretch to reach the far end
      else if (rest > 0) while (start < b0 && dist(start, a0) < rest / 2) start++; // or centre the row
      for (let k = start, prev = -1; k <= b0; k++) {
        if (prev >= 0 && dist(k, prev) < step - 1e-9) continue;
        const x = roundMm(xs[k]), y = roundMm(ys[k]);
        if (!fits(x, y, size)) continue;
        place(x, y, size, colorId);
        placed++;
        prev = k;
      }
      a0 = b0 + 1;
    }
    return placed;
  };

  // 0. Thin strokes: lettering and line art too narrow for two rows of stones get one row along
  //    their centre, in the stroke's own colour. This runs first so that the strokes stay
  //    continuous; everything else works around them.
  const strict = settings.mode === "mixed";
  const lineSizes = strict ? [...fillSizes].reverse() : edgeSize ? [edgeSize] : [];
  let features: ThinFeatures | null = null;
  if (lineSizes.length && (strict || settings.followLines)) {
    onProgress({ stage: "Following thin lines", fraction: 0.18 });
    const smallestLine = lineSizes[0];
    // Mixed mode can fill anything at least two rows wide with contour rows; the other modes cannot.
    // A stroke gets a single row when one stone of an available size fills its width: up to twice
    // the largest size, but never more than four of the smallest across,
    // so that small shapes keep their outline.
    const largestLine = lineSizes[lineSizes.length - 1];
    const maxWidth = strict
      ? Math.max(smallestLine.diameterMm + pitchOf(smallestLine), Math.min(2 * largestLine.diameterMm, 4 * smallestLine.diameterMm))
      : 1.6 * smallestLine.diameterMm;
    features = findThinFeatures(analysis, maxWidth, smallestLine.diameterMm);
    if (settings.followLines) {
      // Frames and large lettering keep their rows unbroken, and small details fit in around
      // them rather than the other way round.
      const lengthOf = (c: Chain) => { let t = 0; for (let k = 2; k < c.length; k += 2) t += Math.hypot(c[k] - c[k - 2], c[k + 1] - c[k - 1]); return t; };
      const byLength = features.strokes.map((stroke) => ({ stroke, length: lengthOf(stroke.chain) }));
      const rank = new Map(features.order.map((label, n) => [label, n]));
      // Colours keep their order (the background's own thin gaps come last); within a colour, longest first.
      byLength.sort((p0, p1) => (rank.get(p0.stroke.label) ?? 0) - (rank.get(p1.stroke.label) ?? 0) || p1.length - p0.length);
      for (const { stroke } of byLength) {
        if (skipLabel[stroke.label]) continue;
        // The largest stone that is not much wider than the stroke; the smallest if none fits.
        let size = smallestLine;
        // A letter needs about five stones of height to read, so small lettering uses small stones throughout.
        for (const s of lineSizes) if (s.diameterMm <= stroke.widthMm * 1.05 && stroke.shapeMm >= 5.5 * pitchOf(s)) size = s;
        diagnostics.lineStones += stringStones(stroke.chain, size, analysis.palette[stroke.label].id);
      }
      if (features.tinyShapes >= 3) {
        const name = smallestLine.name;
        const readable = 5 * pitchOf(smallestLine);
        const scale = readable / features.tinyShapeMm;
        warnings.push(
          `${features.tinyShapes} small details, such as small lettering, are only about ${features.tinyShapeMm.toFixed(1)} mm tall. ` +
          `That is ${Math.max(1, Math.round(features.tinyShapeMm / smallestLine.diameterMm))} ${name} stones high, too few to read: lettering needs to be about 5 stones tall (${readable.toFixed(0)} mm with ${name}). ` +
          `To make them readable, use a canvas about ${scale.toFixed(1)} times larger (${Math.ceil((canvas.widthMm * scale) / 10)} × ${Math.ceil((canvas.heightMm * scale) / 10)} cm) or stones of ${(features.tinyShapeMm / 5.5).toFixed(1)} mm or smaller. Otherwise delete those stones in the editor.`,
        );
      }
    }
  }

  if (strict && features) {
    // Mixed mode keeps every stone inside its own colour, so the stones reproduce the picture's
    // shapes exactly instead of blurring their edges.
    const { depthMm, thin, order } = features;
    const { labels, width: w, height: h } = analysis;
    const background = order[order.length - 1];
    const sizesDesc = fillSizes; // largest first
    const spread = 1 / Math.sqrt(settings.density);
    const band = new Uint8Array(w * h);

    // 1. Contour rows: each region is filled from its edge inwards with rows that follow its
    //    outline, the way a shape is drawn. The first row sits just inside the edge.
    order.forEach((label, n) => {
      if (skipLabel[label]) return;
      onProgress({ stage: "Following shapes", fraction: 0.3 + (0.3 * n) / order.length });
      const pixels: number[] = [];
      let deepest = 0;
      for (let i = 0; i < labels.length; i++) {
        if (labels[i] !== label || thin[i]) continue;
        pixels.push(i);
        if (depthMm[i] > deepest) deepest = depthMm[i];
      }
      const colorId = analysis.palette[label].id;
      let previous: StoneSizeDef | null = null, depth = 0;
      for (let ring = 0; ; ring++) {
        let size: StoneSizeDef | null = null, level = 0;
        for (const s of ring === 0 && edgeSize ? [edgeSize] : sizesDesc) {
          const at: number = previous ? depth + (previous.diameterMm / 2 + clearance.gap(previous.id, s.id) + s.diameterMm / 2) * spread + ROUNDING_PAD : s.diameterMm / 2 + 0.02;
          const needs = ring === 0 && edgeSize ? 0 : (ruleById.get(s.id)?.minSpaceMm ?? 0);
          if (at < needs || at > deepest) continue;
          size = s;
          level = at;
          break;
        }
        if (!size) break;
        // The row runs along the edge of everything at least this deep inside the region.
        let any = false;
        for (const i of pixels) {
          if (depthMm[i] < level) continue;
          const x = i % w, y = (i / w) | 0;
          const shallow = (j: number) => labels[j] !== label || depthMm[j] < level;
          if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || shallow(i - 1) || shallow(i + 1) || shallow(i - w) || shallow(i + w)) { band[i] = 1; any = true; }
        }
        if (!any) break;
        for (const chain of traceChains(band, w, h, 1)) stringStones(chain, size, colorId);
        for (const i of pixels) band[i] = 0;
        previous = size;
        depth = level;
        // The background gets one row to hug the shapes on it; a regular pattern fills the rest.
        if (label === background && order.length > 1) break;
      }
    });

    /** A stone may go here only if it fits inside the colour region under its centre. */
    const tryInside = (xRaw: number, yRaw: number, size: StoneSizeDef, minSpaceMm: number, counted: boolean, only = -1): void => {
      const x = roundMm(xRaw), y = roundMm(yRaw);
      const cx = Math.floor(mapper.mmToPxX(x)), cy = Math.floor(mapper.mmToPxY(y));
      if (cx < 0 || cy < 0 || cx >= w || cy >= h) return;
      const i = cy * w + cx, label = labels[i];
      if (only >= 0 && label !== only) return;
      if (counted) diagnostics.candidates++;
      if (label === EMPTY || skipLabel[label]) { if (counted) diagnostics.rejectedCoverage++; return; }
      // Thin strokes already have their row of stones; extra ones beside it would make it lumpy.
      if (settings.followLines && thin[i]) return;
      if (depthMm[i] < size.diameterMm / 2 - 0.1 || depthMm[i] < minSpaceMm) { if (counted) diagnostics.rejectedSpace++; return; }
      if (!fits(x, y, size)) { if (counted) diagnostics.rejectedCollision++; return; }
      place(x, y, size, analysis.palette[label].id);
    };

    // 2. The background: a regular honeycomb, largest size first.
    sizesDesc.forEach((size, i) => {
      onProgress({ stage: `Placing ${size.name}`, fraction: 0.6 + (0.2 * i) / sizesDesc.length });
      const pitch = pitchOf(size) * spread + ROUNDING_PAD;
      forEachLatticePoint(domain, size.diameterMm, { hex: true, pitch }, (x, y) => tryInside(x, y, size, ruleById.get(size.id)?.minSpaceMm ?? 0, true, order.length > 1 ? background : -1));
    });

    // 3. Whatever is still bare: sweep a fine grid and place a stone wherever one fits.
    if (settings.density >= 0.95) {
      sizesDesc.forEach((size, i) => {
        onProgress({ stage: "Filling gaps", fraction: 0.82 + (0.1 * i) / sizesDesc.length });
        forEachLatticePoint(domain, size.diameterMm, { hex: false, pitch: pitchOf(size) / 4 }, (x, y) => tryInside(x, y, size, ruleById.get(size.id)?.minSpaceMm ?? 0, false));
      });
    }
  } else {
    // 1. Outlines: string stones along the image's edges.
    if (edgeSize) {
      onProgress({ stage: "Tracing outlines", fraction: 0.3 });
      const size = edgeSize;
      const px = mapper.pxPerMm;
      const chains = traceChains(analysis.edges, analysis.width, analysis.height, Math.ceil(size.diameterMm * px * 1.5));
      const window = Math.round(settings.edgeSmoothing * size.diameterMm * px * 2);
      const step = pitchOf(size) / settings.density + ROUNDING_PAD;
      for (const raw of chains) {
        const chain = smoothChain(raw, window);
        const n = chain.length / 2;
        const xs = new Float32Array(n), ys = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          xs[i] = mapper.pxToMmX(chain[i * 2]);
          ys[i] = mapper.pxToMmY(chain[i * 2 + 1]);
        }
        walkPolyline(xs, ys, step, (x, y) => void tryPlace(x, y, size, "edge", 0));
      }
    }

    // 2. Fill: one lattice pass per size, largest first. Smaller stones fill what larger ones left.
    const hex = settings.mode !== "grid";
    fillSizes.forEach((size, i) => {
      onProgress({ stage: `Placing ${size.name}`, fraction: 0.4 + (0.45 * i) / fillSizes.length });
      const minSpace = settings.mode === "mixed" ? (ruleById.get(size.id)?.minSpaceMm ?? 0) : 0;
      const pitch = pitchOf(size) / Math.sqrt(settings.density) + (hex ? ROUNDING_PAD : 0);
      forEachLatticePoint(domain, size.diameterMm, { hex, pitch }, (x, y) => void tryPlace(x, y, size, "fill", minSpace));
    });

    // 3. Lattices of different sizes do not mesh, and outlines cut across them, which leaves
    //    bare pockets. Sweep a fine grid, largest size first, and place a stone wherever one fits.
    if ((settings.mode === "mixed" || settings.mode === "detail") && settings.density >= 0.95) {
      fillSizes.forEach((size, i) => {
        onProgress({ stage: "Filling gaps", fraction: 0.85 + (0.07 * i) / fillSizes.length });
        const minSpace = settings.mode === "mixed" ? (ruleById.get(size.id)?.minSpaceMm ?? 0) : 0;
        forEachLatticePoint(domain, size.diameterMm, { hex: false, pitch: pitchOf(size) / 3 }, (x, y) => void tryPlace(x, y, size, "fill", minSpace, true));
      });
    }

  }

  // 4. Drop stray stones with no neighbour: they read as noise, not as part of the picture.
  let result = stones;
  if (settings.removeIsolated && stones.length > 1) {
    onProgress({ stage: "Cleaning up", fraction: 0.93 });
    const spread = 1.8 / Math.sqrt(settings.density);
    result = stones.filter((s) => {
      const reach = (s.d / 2 + maxD / 2 + Math.max(0, clearance.maxGap)) * spread;
      return index.forEachInBox(s.x - reach, s.y - reach, s.x + reach, s.y + reach, (o) => {
        if (o === s) return false;
        const limit = (s.d / 2 + o.d / 2 + Math.max(0, clearance.gap(s.sizeId, o.sizeId))) * spread;
        return Math.hypot(o.x - s.x, o.y - s.y) <= limit;
      });
    });
    diagnostics.removedIsolated = stones.length - result.length;
  }

  // 5. Number the stones in reading order, which is also a sensible order to glue them in.
  result.sort((a, b) => a.y - b.y || a.x - b.x);
  result.forEach((s, i) => (s.id = i + 1));

  if (result.length === 0) warnings.push("No stones were placed. The image may be fully transparent, or every colour in it is set to be left empty.");
  onProgress({ stage: "Done", fraction: 1 });
  return { stones: result, sizeRules: rules, warnings, diagnostics };
}
