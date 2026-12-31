import { describe, expect, it } from "vitest";
import { analysisSize, fitImageRect, fromMm, PixelMapper, printableArea, PT_PER_MM, toMm, validateCanvas } from "../units";

describe("unit conversion", () => {
  it("converts millimetres, centimetres and inches to millimetres", () => {
    expect(toMm(300, "mm")).toBe(300);
    expect(toMm(30, "cm")).toBe(300);
    expect(toMm(12, "in")).toBeCloseTo(304.8, 10);
    expect(fromMm(254, "in")).toBeCloseTo(10, 10);
    expect(fromMm(toMm(7.25, "in"), "in")).toBeCloseTo(7.25, 10);
  });
  it("uses 72 points per inch for print", () => {
    expect(25.4 * PT_PER_MM).toBeCloseTo(72, 10);
  });
});

describe("canvas geometry", () => {
  const canvas = { widthMm: 300, heightMm: 400, marginMm: 10 };
  it("subtracts the margin for the printable area", () => {
    expect(printableArea(canvas)).toEqual({ x: 10, y: 10, w: 280, h: 380 });
  });
  it("keeps the image aspect ratio with contain", () => {
    const r = fitImageRect(2, canvas, "contain");
    expect(r.w / r.h).toBeCloseTo(2, 10);
    expect(r.w).toBeCloseTo(280, 10);
    expect(r.y).toBeCloseTo(10 + (380 - 140) / 2, 10);
  });
  it("covers the area with cover and fills it with stretch", () => {
    const c = fitImageRect(2, canvas, "cover");
    expect(c.w / c.h).toBeCloseTo(2, 10);
    expect(c.h).toBeCloseTo(380, 10);
    expect(fitImageRect(2, canvas, "stretch")).toEqual({ x: 10, y: 10, w: 280, h: 380 });
  });
  it("rejects impossible canvases", () => {
    expect(validateCanvas(canvas)).toEqual([]);
    expect(validateCanvas({ widthMm: 0, heightMm: 400, marginMm: 0 }).length).toBeGreaterThan(0);
    expect(validateCanvas({ widthMm: 100, heightMm: 100, marginMm: 50 }).length).toBeGreaterThan(0);
    expect(validateCanvas({ widthMm: NaN, heightMm: 100, marginMm: 0 }).length).toBeGreaterThan(0);
  });
});

describe("pixel to millimetre mapping", () => {
  it("scales coordinates through the image rectangle, not 1 px = 1 mm", () => {
    const m = new PixelMapper(1000, 500, { x: 20, y: 30, w: 200, h: 100 });
    expect(m.pxPerMmX).toBe(5);
    expect(m.mmToPxX(20)).toBe(0);
    expect(m.mmToPxX(120)).toBe(500);
    expect(m.pxToMmY(250)).toBe(80);
    expect(m.pxToMmX(m.mmToPxX(77.7))).toBeCloseTo(77.7, 10);
  });
  it("chooses an analysis size with the image's aspect ratio and a pixel budget", () => {
    const s = analysisSize({ x: 0, y: 0, w: 300, h: 400 }, 2);
    expect(s.width / s.height).toBeCloseTo(0.75, 2);
    expect(s.width * s.height).toBeLessThanOrEqual(2_450_000);
  });
});
