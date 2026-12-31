import { describe, expect, it } from "vitest";
import { PaletteMapper } from "../color";
import { boxBlur, createRaster } from "../image/ops";
import { colorDistance, describeColor, extractPalette } from "../image/palette";
import { COLORS, fillRect, testImage } from "./helpers";

describe("extractPalette", () => {
  it("finds the solid colours of an image with their share of the area", () => {
    const img = createRaster(100, 100, [10, 10, 10, 255]);
    fillRect(img, 0, 0, 100, 30, [212, 164, 55, 255]); // gold, 30%
    fillRect(img, 0, 30, 20, 100, [200, 16, 46, 255]); // red, 14%
    const found = extractPalette(img);
    expect(found.map((c) => c.hex)).toEqual(["#0a0a0a", "#d4a437", "#c8102e"]);
    expect(found[0].share).toBeCloseTo(0.56, 2);
    expect(found[1].share).toBeCloseTo(0.3, 2);
    expect(found.reduce((a, c) => a + c.share, 0)).toBeCloseTo(1, 5);
  });

  it("merges near-identical shades and ignores specks and transparent pixels", () => {
    const img = createRaster(100, 100, [0, 0, 0, 0]);
    fillRect(img, 0, 0, 50, 100, [200, 16, 46, 255]);
    fillRect(img, 50, 0, 80, 100, [206, 22, 50, 255]); // slightly different red
    fillRect(img, 0, 0, 3, 3, [0, 0, 255, 255]); // 9 px speck
    const found = extractPalette(img);
    expect(found).toHaveLength(1);
    expect(found[0].share).toBeCloseTo(1, 1);
    expect(colorDistance(found[0].hex, "#c8102e")).toBeLessThan(0.02);
  });

  it("respects the maximum and returns nothing for a fully transparent image", () => {
    expect(extractPalette(testImage(), { maxColors: 2 })).toHaveLength(2);
    expect(extractPalette(createRaster(20, 20, [0, 0, 0, 0]))).toEqual([]);
  });
});

describe("blend colours", () => {
  it("does not report the grey fringe between black and white as a colour of the design", () => {
    const img = createRaster(300, 300, [255, 255, 255, 255]);
    for (let k = 0; k < 12; k++) fillRect(img, 20 + k * 22, 20, 30 + k * 22, 280, [10, 10, 10, 255]); // 12 black strokes
    fillRect(img, 20, 120, 280, 180, [253, 189, 37, 255]); // a yellow band across them
    const soft = boxBlur(boxBlur(img, 1), 1); // soft edges, as in a scaled or anti-aliased image
    const found = extractPalette(soft).map((c) => describeColor(c.hex));
    expect(found.sort()).toEqual(["Black", "White", "Yellow"]);
  });

  it("keeps a real grey area", () => {
    const img = createRaster(200, 200, [255, 255, 255, 255]);
    fillRect(img, 20, 20, 100, 100, [128, 128, 128, 255]);
    fillRect(img, 110, 110, 190, 190, [10, 10, 10, 255]);
    expect(extractPalette(boxBlur(img, 1)).map((c) => describeColor(c.hex)).sort()).toEqual(["Black", "Grey", "White"]);
  });
});

describe("describeColor", () => {
  it("names colours plainly", () => {
    const names = { "#ffffff": "White", "#0a0a0a": "Black", "#c8102e": "Red", "#fdbd25": "Yellow", "#1f4fbf": "Blue", "#2e8b57": "Green", "#f7b6cf": "Pink", "#808080": "Grey" };
    for (const [hex, name] of Object.entries(names)) expect(describeColor(hex)).toBe(name);
  });
});

describe("palette matching", () => {
  it("matches a neutral grey to a neutral stone, not to a colour of similar lightness", () => {
    const palette = [...COLORS, { id: "silver", name: "Silver", hex: "#a9adb3" }];
    const mapper = new PaletteMapper(palette);
    expect(mapper.nearest(0x5c, 0x5c, 0x5c)).toBe(palette.length - 1);
    expect(palette[mapper.nearest(0x32, 0x32, 0x32)].id).toBe("black");
  });
});
