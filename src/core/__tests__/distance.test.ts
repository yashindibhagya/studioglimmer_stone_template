import { expect, it } from "vitest";
import { distanceToMask } from "../placement/analysis";
it("edt matches brute force", () => {
  const w = 37, h = 23, m = new Uint8Array(w * h);
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < 9; i++) m[Math.floor(rnd() * w * h)] = 1;
  const d = distanceToMask(m, w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let best = Infinity;
    for (let j = 0; j < w * h; j++) if (m[j]) best = Math.min(best, Math.hypot(x - (j % w), y - ((j / w) | 0)));
    expect(d[y * w + x]).toBeCloseTo(best, 4);
  }
  expect(distanceToMask(new Uint8Array(12), 4, 3)[0]).toBeGreaterThan(1e4);
});
