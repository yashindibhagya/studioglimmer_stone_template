import { describe, expect, it } from "vitest";
import { createRaster } from "../image/ops";
import { generatePlacement, type PlacementInput } from "../placement/engine";
import { validateDesign } from "../placement/validate";
import type { PlacementSettings, Raster } from "../types";
import { fitImageRect, printableArea } from "../units";
import { COLORS, fillRect, settings, SIZES } from "./helpers";

const canvas = { widthMm: 120, heightMm: 90, marginMm: 5 };
const WHITE = [{ id: "white", name: "White", hex: "#f7f7f7" }];

/** Black on the left third, a grey ramp in the middle, white on the right third. */
function ramp(w = 480, h = 360): Raster {
  const r = createRaster(w, h, [0, 0, 0, 255]);
  for (let y = 0; y < h; y++) for (let x = w / 3; x < w; x++) {
    const v = x >= (2 * w) / 3 ? 255 : Math.round(((x - w / 3) / (w / 3)) * 255);
    r.data.set([v, v, v, 255], (y * w + x) * 4);
  }
  return r;
}

function run(over: Partial<PlacementSettings> = {}, raster = ramp(), extra: Partial<PlacementInput> = {}) {
  const imageRect = fitImageRect(raster.width / raster.height, canvas, "contain");
  const s = settings({ mode: "portrait", detailSensitivity: 0, ...over });
  const sizes = [SIZES[0]];
  const result = generatePlacement({ raster, canvas, imageRect, sizes, palette: WHITE, settings: s, ...extra });
  return { ...result, imageRect, sizes: extra.sizes ?? sizes, settings: s };
}

describe("portrait placement", () => {
  it("puts more stones where the picture is brighter and none where it is black", () => {
    const { stones, imageRect } = run();
    const third = (n: number) => stones.filter((s) => s.x >= imageRect.x + (imageRect.w * n) / 3 && s.x < imageRect.x + (imageRect.w * (n + 1)) / 3).length;
    expect(third(0)).toBe(0);
    expect(third(1)).toBeGreaterThan(20);
    expect(third(2)).toBeGreaterThan(third(1) * 1.5);
  });

  it("packs the brightest areas close to a honeycomb", () => {
    const white = createRaster(400, 300, [255, 255, 255, 255]);
    fillRect(white, 0, 0, 40, 40, [0, 0, 0, 255]); // gives the picture a tonal range
    const { stones, imageRect } = run({}, white);
    const pitch = SIZES[0].diameterMm + SIZES[0].clearanceMm;
    const honeycomb = (imageRect.w * imageRect.h) / (pitch * pitch * (Math.sqrt(3) / 2));
    expect(stones.length).toBeGreaterThan(honeycomb * 0.7);
  });

  it("never breaks the clearance or the printable area, with one size or several", () => {
    for (const sizes of [[SIZES[0]], SIZES.slice(0, 3)]) {
      const { stones, settings: s } = run({}, ramp(), { sizes });
      const issues = validateDesign(stones, sizes, printableArea(canvas), s);
      expect(issues.tooClose.size + issues.overlapping.size + issues.outOfBounds.size).toBe(0);
      expect(stones.length).toBeGreaterThan(100);
    }
  });

  it("keeps larger stones to the bright, even areas", () => {
    const sizes = SIZES.slice(0, 2);
    const { stones, imageRect } = run({}, ramp(), { sizes });
    const large = stones.filter((s) => s.sizeId === sizes[1].id);
    expect(large.length).toBeGreaterThan(0);
    for (const s of large) expect(s.x).toBeGreaterThan(imageRect.x + imageRect.w * 0.5);
  });

  it("uses only the selected colour and gives the same design every time", () => {
    const a = run(), b = run();
    expect(new Set(a.stones.map((s) => s.colorId))).toEqual(new Set(["white"]));
    expect(b.stones).toEqual(a.stones);
  });

  it("can place stones on the dark areas instead", () => {
    const { stones, imageRect } = run({ portraitInvert: true });
    const left = stones.filter((s) => s.x < imageRect.x + imageRect.w / 3).length;
    const right = stones.filter((s) => s.x >= imageRect.x + (imageRect.w * 2) / 3).length;
    expect(right).toBe(0);
    expect(left).toBeGreaterThan(100);
  });

  it("leaves transparent parts and colours marked empty bare", () => {
    const img = ramp();
    for (let i = 0; i < img.width * img.height; i++) if (i % img.width >= (img.width * 5) / 6) img.data[i * 4 + 3] = 0;
    const { stones, imageRect } = run({}, img);
    expect(stones.filter((s) => s.x > imageRect.x + (imageRect.w * 5) / 6 + 1).length).toBe(0);
    const skipped = run({ skipColorIds: ["clear"] }, ramp(), { palette: COLORS });
    expect(skipped.stones.every((s) => s.colorId !== "clear")).toBe(true);
  });
});
