import { describe, expect, it } from "vitest";
import { PaletteMapper, hexToRgb, normalizeHex, reducePalette, rgbToHex } from "../color";
import { applyAdjustments, brightnessContrast, contentBounds, createRaster, crop, edgeDetect, grayscale, invert, removeBackground, resize, rotate, threshold } from "../image/ops";
import { detectImageKind, validateImageFile } from "../image/validate";
import { DEFAULT_ADJUSTMENTS } from "../types";
import { COLORS, fillRect } from "./helpers";

const px = (r: { data: Uint8ClampedArray; width: number }, x: number, y: number) => Array.from(r.data.subarray((y * r.width + x) * 4, (y * r.width + x) * 4 + 4));

describe("file validation", () => {
  const pad = (head: number[]) => new Uint8Array([...head, ...new Array(32).fill(0)]);
  it("recognises each supported format by its content", () => {
    expect(detectImageKind(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("png");
    expect(detectImageKind(pad([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
    expect(detectImageKind(new Uint8Array([...new TextEncoder().encode("RIFF"), 1, 2, 3, 4, ...new TextEncoder().encode("WEBPVP8 "), 0, 0]))).toBe("webp");
    expect(detectImageKind(new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe("svg");
  });
  it("rejects invalid files with a readable message", () => {
    expect(() => validateImageFile(new Uint8Array())).toThrow(/empty/);
    expect(() => validateImageFile(new TextEncoder().encode("this is just a text file, not an image at all"))).toThrow(/not a PNG/);
    expect(() => validateImageFile(pad([0x25, 0x50, 0x44, 0x46]))).toThrow(/not a PNG/);
  });
});

describe("pixel operations", () => {
  it("never modifies the source image", () => {
    const src = createRaster(8, 8, [100, 150, 200, 255]);
    const before = Array.from(src.data);
    applyAdjustments(src, { ...DEFAULT_ADJUSTMENTS, brightness: 40, contrast: 30, grayscale: true, invert: true, threshold: 128, removeBackground: true, rotation: 90, crop: { x: 0, y: 0, w: 0.5, h: 0.5 } });
    expect(Array.from(src.data)).toEqual(before);
  });
  it("converts to grayscale and inverts", () => {
    const g = grayscale(createRaster(2, 2, [255, 0, 0, 255]));
    expect(px(g, 0, 0)).toEqual([76, 76, 76, 255]);
    expect(px(invert(createRaster(1, 1, [10, 20, 30, 200])), 0, 0)).toEqual([245, 235, 225, 200]);
  });
  it("adjusts brightness and contrast", () => {
    const base = createRaster(1, 1, [100, 100, 100, 255]);
    expect(px(brightnessContrast(base, 0, 0), 0, 0)).toEqual([100, 100, 100, 255]);
    expect(px(brightnessContrast(base, 20, 0), 0, 0)[0]).toBe(151);
    expect(px(brightnessContrast(base, 0, 50), 0, 0)[0]).toBeLessThan(100);
  });
  it("thresholds to pure black and white", () => {
    const r = createRaster(2, 1, [200, 200, 200, 255]);
    r.data.set([40, 40, 40, 255], 4);
    const t = threshold(r, 128);
    expect(px(t, 0, 0).slice(0, 3)).toEqual([255, 255, 255]);
    expect(px(t, 1, 0).slice(0, 3)).toEqual([0, 0, 0]);
  });
  it("rotates and crops with the right dimensions", () => {
    const r = createRaster(4, 2, [0, 0, 0, 255]);
    r.data.set([255, 0, 0, 255], 0); // top-left red
    const q = rotate(r, 90);
    expect([q.width, q.height]).toEqual([2, 4]);
    expect(px(q, 1, 0).slice(0, 3)).toEqual([255, 0, 0]); // top-left moves to top-right
    expect(px(rotate(r, 180), 3, 1).slice(0, 3)).toEqual([255, 0, 0]);
    expect(px(rotate(r, 270), 0, 3).slice(0, 3)).toEqual([255, 0, 0]);
    const c = crop(r, { x: 0.5, y: 0, w: 0.5, h: 1 });
    expect([c.width, c.height]).toEqual([2, 2]);
  });
  it("resizes high-resolution images down by averaging", () => {
    const big = createRaster(2000, 1500, [10, 200, 30, 255]);
    fillRect(big, 0, 0, 1000, 1500, [250, 0, 0, 255]);
    const small = resize(big, 200, 150);
    expect([small.width, small.height]).toEqual([200, 150]);
    expect(px(small, 10, 10)).toEqual([250, 0, 0, 255]);
    expect(px(small, 190, 140)).toEqual([10, 200, 30, 255]);
  });
  it("keeps transparency when resizing transparent images", () => {
    const r = createRaster(100, 100, [0, 0, 0, 0]);
    fillRect(r, 50, 0, 100, 100, [255, 255, 255, 255]);
    const s = resize(r, 10, 10);
    expect(px(s, 1, 5)[3]).toBe(0);
    expect(px(s, 8, 5)).toEqual([255, 255, 255, 255]);
  });
  it("finds edges only where the image changes", () => {
    const r = createRaster(20, 20, [255, 255, 255, 255]);
    fillRect(r, 10, 0, 20, 20, [0, 0, 0, 255]);
    const e = edgeDetect(r);
    expect(px(e, 10, 10)[0]).toBeLessThan(50);
    expect(px(e, 3, 10)[0]).toBe(255);
    expect(px(e, 17, 10)[0]).toBe(255);
  });
  it("removes the background but keeps same-coloured areas enclosed by the subject", () => {
    const r = createRaster(40, 40, [255, 255, 255, 255]);
    fillRect(r, 10, 10, 30, 30, [200, 0, 0, 255]);
    fillRect(r, 18, 18, 22, 22, [255, 255, 255, 255]); // white hole inside the subject
    const out = removeBackground(r, 10);
    expect(px(out, 2, 2)[3]).toBe(0);
    expect(px(out, 15, 15)[3]).toBe(255);
    expect(px(out, 20, 20)[3]).toBe(255);
  });
});

describe("colour mapping", () => {
  it("parses and formats hex colours", () => {
    expect(normalizeHex("FFF")).toBe("#ffffff");
    expect(normalizeHex("#12abEF")).toBe("#12abef");
    expect(normalizeHex("nope")).toBeNull();
    expect(rgbToHex(hexToRgb("#c8102e"))).toBe("#c8102e");
  });
  it("maps image colours to the nearest stone colour", () => {
    const m = new PaletteMapper(COLORS);
    expect(COLORS[m.nearest(20, 20, 25)].id).toBe("black");
    expect(COLORS[m.nearest(250, 250, 250)].id).toBe("clear");
    expect(COLORS[m.nearest(220, 40, 50)].id).toBe("red");
    expect(COLORS[m.nearest(40, 90, 200)].id).toBe("blue");
  });
  it("groups similar colours when the colour count is capped", () => {
    const hist = new Uint32Array(32768);
    const add = (r: number, g: number, b: number, n: number) => (hist[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)] += n);
    add(10, 10, 10, 5000); add(250, 250, 250, 3000); add(200, 20, 40, 400); add(30, 80, 190, 50);
    expect(reducePalette(hist, COLORS, 4).map((i) => COLORS[i].id)).toEqual(["black", "clear", "red", "blue"]);
    expect(reducePalette(hist, COLORS, 2).map((i) => COLORS[i].id)).toEqual(["black", "clear"]);
    // Colours the image never uses are dropped even without a cap.
    const mono = new Uint32Array(32768);
    mono[0] = 100;
    expect(reducePalette(mono, COLORS, 4).map((i) => COLORS[i].id)).toEqual(["black"]);
  });

  it("finds the non-transparent part of an image", () => {
    const r = createRaster(100, 50, [0, 0, 0, 0]);
    fillRect(r, 10, 5, 90, 45, [200, 10, 10, 255]);
    expect(contentBounds(r)).toEqual({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
    const cut = crop(r, contentBounds(r)!);
    expect([cut.width, cut.height]).toEqual([80, 40]);
    expect(contentBounds(cut)).toBeNull();
    expect(contentBounds(createRaster(8, 8, [0, 0, 0, 0]))).toBeNull();
  });
});
