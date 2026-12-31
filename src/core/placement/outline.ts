/** Links edge pixels into ordered polylines so stones can be strung along them at an even pitch. */

export type Chain = Float32Array; // x0, y0, x1, y1, … in pixels

const NX = [1, 1, 0, -1, -1, -1, 0, 1];
const NY = [0, 1, 1, 1, 0, -1, -1, -1];

export function traceChains(edges: Uint8Array, w: number, h: number, minPoints: number): Chain[] {
  const visited = new Uint8Array(w * h);
  const chains: Chain[] = [];

  const walk = (start: number, dirX: number, dirY: number): number[] => {
    const out: number[] = [];
    let cur = start;
    for (;;) {
      const cx = cur % w, cy = (cur / w) | 0;
      let best = -1, bestScore = -Infinity, bx = 0, by = 0;
      for (let k = 0; k < 8; k++) {
        const x = cx + NX[k], y = cy + NY[k];
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const j = y * w + x;
        if (!edges[j] || visited[j]) continue;
        // Prefer continuing straight; break ties towards 4-connected neighbours.
        const len = k % 2 === 0 ? 1 : Math.SQRT2;
        const score = (NX[k] * dirX + NY[k] * dirY) / len + (k % 2 === 0 ? 0.1 : 0);
        if (score > bestScore) { bestScore = score; best = j; bx = NX[k]; by = NY[k]; }
      }
      if (best < 0) return out;
      visited[best] = 1;
      out.push(best);
      // Blend the direction so one jagged pixel does not turn the walk around.
      dirX = dirX * 0.5 + bx; dirY = dirY * 0.5 + by;
      cur = best;
    }
  };

  for (let i = 0; i < edges.length; i++) {
    if (!edges[i] || visited[i]) continue;
    visited[i] = 1;
    const forward = walk(i, 0, 0);
    let dx = 0, dy = 0;
    if (forward.length) { dx = (i % w) - (forward[0] % w); dy = ((i / w) | 0) - ((forward[0] / w) | 0); }
    const backward = walk(i, dx, dy);
    const all = backward.reverse().concat([i], forward);
    // Lines two pixels thick leave a parallel twin behind; retire it.
    for (const p of all) {
      const px = p % w, py = (p / w) | 0;
      for (let k = 0; k < 8; k++) {
        const x = px + NX[k], y = py + NY[k];
        if (x >= 0 && y >= 0 && x < w && y < h) visited[y * w + x] = 1;
      }
    }
    if (all.length < minPoints) continue;
    const chain = new Float32Array(all.length * 2);
    for (let k = 0; k < all.length; k++) {
      chain[k * 2] = (all[k] % w) + 0.5;
      chain[k * 2 + 1] = ((all[k] / w) | 0) + 0.5;
    }
    chains.push(chain);
  }
  // Long outlines first, so the main contours get the best spacing.
  return chains.sort((a, b) => b.length - a.length);
}

/** Moving-average smoothing. Closed loops wrap around; open lines keep their end points. */
export function smoothChain(chain: Chain, window: number): Chain {
  const n = chain.length / 2;
  const half = Math.min(Math.floor(window / 2), Math.floor((n - 1) / 2));
  if (half < 1) return chain;
  const closed = Math.hypot(chain[0] - chain[(n - 1) * 2], chain[1] - chain[(n - 1) * 2 + 1]) <= 2.5;
  const out = new Float32Array(chain.length);
  for (let i = 0; i < n; i++) {
    const reach = closed ? half : Math.min(half, i, n - 1 - i);
    let sx = 0, sy = 0;
    for (let k = -reach; k <= reach; k++) {
      const j = (i + k + n) % n;
      sx += chain[j * 2]; sy += chain[j * 2 + 1];
    }
    out[i * 2] = sx / (2 * reach + 1);
    out[i * 2 + 1] = sy / (2 * reach + 1);
  }
  return out;
}

/**
 * Calls `visit` along a polyline (in millimetres) so that consecutive points are `step` apart
 * in a straight line. Measuring the chord rather than the path length keeps stones on a tight
 * curve from ending up closer together than the pitch.
 */
export function walkPolyline(xs: Float32Array | number[], ys: Float32Array | number[], step: number, visit: (x: number, y: number) => void): void {
  if (xs.length === 0) return;
  let lx = xs[0], ly = ys[0];
  visit(lx, ly);
  for (let i = 1; i < xs.length; i++) {
    const far = Math.hypot(xs[i] - lx, ys[i] - ly);
    if (far < step) continue;
    // The target distance is crossed on the segment ending at vertex i; interpolate to it.
    const near = Math.hypot(xs[i - 1] - lx, ys[i - 1] - ly);
    const t = far === near ? 1 : Math.min(1, Math.max(0, (step - near) / (far - near)));
    let x = xs[i - 1] + (xs[i] - xs[i - 1]) * t, y = ys[i - 1] + (ys[i] - ys[i - 1]) * t;
    if (Math.hypot(x - lx, y - ly) < step) { x = xs[i]; y = ys[i]; }
    visit(x, y);
    lx = x; ly = y;
  }
}
