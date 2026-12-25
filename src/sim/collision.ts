import { Vector3 } from '@babylonjs/core/Maths/math.vector';

/** A one-sided triangle; `n` points into the space the ship can fly in. */
export interface Triangle {
  a: Vector3;
  b: Vector3;
  c: Vector3;
  n: Vector3;
  /** Bounds, for cheap rejection. */
  min: Vector3;
  max: Vector3;
}

export function makeTriangle(a: Vector3, b: Vector3, c: Vector3): Triangle | null {
  const n = Vector3.Cross(b.subtract(a), c.subtract(a));
  const len = n.length();
  if (len < 1e-8) return null;
  const min = Vector3.Minimize(a, Vector3.Minimize(b, c));
  const max = Vector3.Maximize(a, Vector3.Maximize(b, c));
  return { a, b, c, n: n.scaleInPlace(1 / len), min, max };
}

/** A plain list (tests, small scenes) or an indexed one (real levels). */
export type Walls = readonly Triangle[] | TriangleGrid;

const CELL = 6;
const key = (x: number, y: number, z: number) => (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512);

/** Spatial index, so cost depends on what is nearby and not on level size. */
export class TriangleGrid {
  private readonly cells = new Map<number, number[]>();
  private readonly seen: Uint32Array;
  private stamp = 0;
  private readonly found: Triangle[] = [];
  /** Moving obstacles such as closed doors; always tested. */
  extra: readonly Triangle[] = [];

  constructor(readonly triangles: readonly Triangle[]) {
    this.seen = new Uint32Array(triangles.length);
    triangles.forEach((t, index) => {
      this.visit(t.min.x, t.min.y, t.min.z, t.max.x, t.max.y, t.max.z, (k) => {
        const cell = this.cells.get(k);
        if (cell) cell.push(index);
        else this.cells.set(k, [index]);
      });
    });
  }

  private visit(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    fn: (key: number) => void,
  ): void {
    for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) {
      for (let y = Math.floor(y0 / CELL); y <= Math.floor(y1 / CELL); y++) {
        for (let z = Math.floor(z0 / CELL); z <= Math.floor(z1 / CELL); z++) fn(key(x, y, z));
      }
    }
  }

  /** Triangles that may touch the box. The array is reused by the next call. */
  query(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Triangle[] {
    const { found, seen } = this;
    found.length = 0;
    const stamp = ++this.stamp;
    this.visit(x0, y0, z0, x1, y1, z1, (k) => {
      const cell = this.cells.get(k);
      if (!cell) return;
      for (const i of cell) {
        if (seen[i] === stamp) continue;
        seen[i] = stamp;
        found.push(this.triangles[i]!);
      }
    });
    for (const t of this.extra) {
      if (t.min.x > x1 || t.max.x < x0 || t.min.y > y1) continue;
      if (t.max.y < y0 || t.min.z > z1 || t.max.z < z0) continue;
      found.push(t);
    }
    return found;
  }
}

/** Closest point on a triangle (Ericson, Real-Time Collision Detection 5.1.5). */
export function closestPoint(p: Vector3, t: Triangle): Vector3 {
  const { a, b, c } = t;
  const ab = b.subtract(a);
  const ac = c.subtract(a);
  const ap = p.subtract(a);
  const d1 = Vector3.Dot(ab, ap);
  const d2 = Vector3.Dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a.clone();
  const bp = p.subtract(b);
  const d3 = Vector3.Dot(ab, bp);
  const d4 = Vector3.Dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b.clone();
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return a.add(ab.scale(d1 / (d1 - d3)));
  const cp = p.subtract(c);
  const d5 = Vector3.Dot(ab, cp);
  const d6 = Vector3.Dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c.clone();
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return a.add(ac.scale(d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    return b.add(c.subtract(b).scale((d4 - d3) / (d4 - d3 + (d5 - d6))));
  }
  const denom = 1 / (va + vb + vc);
  return a.add(ab.scale(vb * denom)).addInPlace(ac.scale(vc * denom));
}

function overlaps(
  t: Triangle,
  x: number,
  y: number,
  z: number,
  x2: number,
  y2: number,
  z2: number,
) {
  return (
    t.min.x <= x2 && t.max.x >= x && t.min.y <= y2 && t.max.y >= y && t.min.z <= z2 && t.max.z >= z
  );
}

export interface RayHit {
  distance: number;
  normal: Vector3;
}

/** Distance along the ray to the first front face, or null. `dir` must be unit length. */
export function raycast(
  walls: Walls,
  origin: Vector3,
  dir: Vector3,
  maxDist: number,
): number | null {
  return raycastHit(walls, origin, dir, maxDist)?.distance ?? null;
}

export function raycastHit(
  walls: Walls,
  origin: Vector3,
  dir: Vector3,
  maxDist: number,
): RayHit | null {
  if (!(walls instanceof TriangleGrid)) return rayList(walls, origin, dir, 0, maxDist);
  // Walk the ray cell by cell and stop at the first piece that hits something.
  for (let from = 0; from < maxDist; from += CELL) {
    const to = Math.min(maxDist, from + CELL);
    const ax = origin.x + dir.x * from;
    const ay = origin.y + dir.y * from;
    const az = origin.z + dir.z * from;
    const bx = origin.x + dir.x * to;
    const by = origin.y + dir.y * to;
    const bz = origin.z + dir.z * to;
    const near = walls.query(
      Math.min(ax, bx),
      Math.min(ay, by),
      Math.min(az, bz),
      Math.max(ax, bx),
      Math.max(ay, by),
      Math.max(az, bz),
    );
    const hit = rayList(near, origin, dir, from, to);
    if (hit) return hit;
  }
  return null;
}

function rayList(
  triangles: readonly Triangle[],
  origin: Vector3,
  dir: Vector3,
  minDist: number,
  maxDist: number,
): RayHit | null {
  let best: RayHit | null = null;
  const start = origin.add(dir.scale(minDist));
  const end = origin.add(dir.scale(maxDist));
  const lo = Vector3.Minimize(start, end);
  const hi = Vector3.Maximize(start, end);
  for (const t of triangles) {
    if (!overlaps(t, lo.x, lo.y, lo.z, hi.x, hi.y, hi.z)) continue;
    if (Vector3.Dot(dir, t.n) >= 0) continue;
    // Möller–Trumbore.
    const e1 = t.b.subtract(t.a);
    const e2 = t.c.subtract(t.a);
    const p = Vector3.Cross(dir, e2);
    const det = Vector3.Dot(e1, p);
    if (Math.abs(det) < 1e-10) continue;
    const s = origin.subtract(t.a);
    const u = Vector3.Dot(s, p) / det;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    const q = Vector3.Cross(s, e1);
    const v = Vector3.Dot(dir, q) / det;
    if (v < -1e-6 || u + v > 1 + 1e-6) continue;
    const dist = Vector3.Dot(e2, q) / det;
    if (dist >= 0 && dist <= maxDist && (best === null || dist < best.distance)) {
      best = { distance: dist, normal: t.n };
    }
  }
  return best;
}

function resolve(triangles: readonly Triangle[], pos: Vector3, vel: Vector3, radius: number): void {
  for (let iteration = 0; iteration < 4; iteration++) {
    let touched = false;
    for (const t of triangles) {
      const { x, y, z } = pos;
      const r = radius;
      if (!overlaps(t, x - r, y - r, z - r, x + r, y + r, z + r)) continue;
      const d = (pos.x - t.a.x) * t.n.x + (pos.y - t.a.y) * t.n.y + (pos.z - t.a.z) * t.n.z;
      // Substeps keep the centre from sinking more than radius/4, so anything
      // further behind the plane belongs to the other side of a thin wall.
      if (d >= radius - 1e-5 || d < -radius * 0.4) continue;
      const q = closestPoint(pos, t);
      const away = pos.subtract(q);
      const dist = away.length();
      if (dist >= radius - 1e-5) continue;
      let normal: Vector3;
      if (d > 1e-5) {
        normal = away.scaleInPlace(1 / dist);
      } else {
        // Behind the plane: only count it when we are straight behind the face.
        if (dist > -d + 1e-4) continue;
        normal = t.n;
      }
      const push = d > 1e-5 ? radius - dist : radius - d;
      pos.addInPlace(normal.scale(push));
      const into = Vector3.Dot(vel, normal);
      // Remove only the velocity into the wall, so the ship slides.
      if (into < 0) vel.subtractInPlace(normal.scale(into));
      touched = true;
    }
    if (!touched) return;
  }
}

/** Move a sphere by vel*dt, sliding along walls. Mutates `pos` and `vel`. */
export function moveSphere(
  walls: Walls,
  pos: Vector3,
  vel: Vector3,
  radius: number,
  dt: number,
): void {
  const steps = Math.max(1, Math.ceil((vel.length() * dt) / (radius * 0.25)));
  for (let i = 0; i < steps; i++) {
    pos.addInPlace(vel.scale(dt / steps));
    const r = radius * 1.5;
    const near =
      walls instanceof TriangleGrid
        ? walls.query(pos.x - r, pos.y - r, pos.z - r, pos.x + r, pos.y + r, pos.z + r)
        : walls;
    resolve(near, pos, vel, radius);
  }
}
