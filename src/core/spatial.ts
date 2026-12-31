/**
 * Uniform-grid spatial index for circles. Collision checks and hit tests look only at the
 * few cells around a point instead of comparing every stone with every other stone.
 */
export interface Circle {
  x: number;
  y: number;
  d: number;
}

export class SpatialIndex<T extends Circle> {
  private readonly cells = new Map<number, T[]>();
  private readonly inv: number;
  private count = 0;
  /** Largest diameter inserted so far; bounds how far a query has to look. */
  maxDiameter = 0;

  constructor(readonly cellSize: number) {
    if (!(cellSize > 0)) throw new Error("Cell size must be positive.");
    this.inv = 1 / cellSize;
  }

  get size(): number {
    return this.count;
  }

  private key(cx: number, cy: number): number {
    // Offsets keep keys unique for slightly negative coordinates.
    return (cx + 32768) * 65536 + (cy + 32768);
  }

  insert(item: T): void {
    const k = this.key(Math.floor(item.x * this.inv), Math.floor(item.y * this.inv));
    const cell = this.cells.get(k);
    if (cell) cell.push(item);
    else this.cells.set(k, [item]);
    if (item.d > this.maxDiameter) this.maxDiameter = item.d;
    this.count++;
  }

  /** Removes an item using the coordinates it was inserted with. */
  remove(item: T, x = item.x, y = item.y): boolean {
    const k = this.key(Math.floor(x * this.inv), Math.floor(y * this.inv));
    const cell = this.cells.get(k);
    if (!cell) return false;
    const i = cell.indexOf(item);
    if (i < 0) return false;
    cell[i] = cell[cell.length - 1];
    cell.pop();
    if (cell.length === 0) this.cells.delete(k);
    this.count--;
    return true;
  }

  /** Calls `visit` for every item whose centre lies within the box; stop early by returning true. */
  forEachInBox(x0: number, y0: number, x1: number, y1: number, visit: (item: T) => boolean | void): boolean {
    const cx0 = Math.floor(x0 * this.inv), cx1 = Math.floor(x1 * this.inv);
    const cy0 = Math.floor(y0 * this.inv), cy1 = Math.floor(y1 * this.inv);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const cell = this.cells.get(this.key(cx, cy));
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          const it = cell[i];
          if (it.x < x0 || it.x > x1 || it.y < y0 || it.y > y1) continue;
          if (visit(it) === true) return true;
        }
      }
    }
    return false;
  }

  /**
   * True when a circle at (x, y) with diameter d would sit closer to an existing circle
   * than allowed: centre distance < d1/2 + d2/2 + gap(other).
   */
  collides(x: number, y: number, d: number, gap: (other: T) => number, maxGap: number, ignore?: (other: T) => boolean): boolean {
    const reach = d / 2 + this.maxDiameter / 2 + Math.max(0, maxGap);
    return this.forEachInBox(x - reach, y - reach, x + reach, y + reach, (o) => {
      if (ignore && ignore(o)) return false;
      const min = d / 2 + o.d / 2 + gap(o);
      if (min <= 0) return false;
      const dx = o.x - x, dy = o.y - y;
      return dx * dx + dy * dy < min * min - 1e-9;
    });
  }

  /** The topmost item containing the point, preferring the nearest centre. */
  hitTest(x: number, y: number, slop = 0): T | null {
    const reach = this.maxDiameter / 2 + slop;
    let best: T | null = null;
    let bestD = Infinity;
    this.forEachInBox(x - reach, y - reach, x + reach, y + reach, (o) => {
      const dist = Math.hypot(o.x - x, o.y - y);
      if (dist <= o.d / 2 + slop && dist < bestD) {
        best = o;
        bestD = dist;
      }
    });
    return best;
  }
}
