import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { mulberry32 } from '../core/rng';
import { addQuad, addTriangle, emptyMesh, type MeshData, type Rgb } from './meshData';

/** Cross-section of the tunnel at one point of its path. */
export interface Ring {
  center: Vector3;
  forward: Vector3;
  right: Vector3;
  up: Vector3;
  halfW: number;
  halfH: number;
  /** Distance travelled along the path. */
  s: number;
  accent: Rgb;
}

export interface Level {
  mesh: MeshData;
  rings: Ring[];
  start: Vector3;
}

const CHAMFER = 1.2;
const RIB_SPACING = 8;
const INSET = 0.04;

const CYAN: Rgb = [0.1, 0.95, 1];
const MAGENTA: Rgb = [1, 0.2, 0.85];
const YELLOW: Rgb = [1, 0.85, 0.15];
const GREEN: Rgb = [0.3, 1, 0.45];
const ORANGE: Rgb = [1, 0.5, 0.1];

const FLOOR: Rgb = [0.09, 0.2, 0.23];
const CEILING: Rgb = [0.24, 0.14, 0.1];
const WALL: Rgb = [0.15, 0.16, 0.27];
const CORNER: Rgb = [0.09, 0.09, 0.16];
/** Side i joins ring points i and i+1; 0 is the floor, 4 the ceiling. */
const SIDES: Rgb[] = [FLOOR, CORNER, WALL, CORNER, CEILING, CORNER, WALL, CORNER];

/** A turtle that lays rings: it goes forward, turns and pitches, and keeps its own up. */
class Path {
  readonly rings: Ring[] = [];
  private position = Vector3.Zero();
  private forward = Vector3.Forward();
  private up = Vector3.Up();
  private s = 0;
  halfW = 4;
  halfH = 3.5;
  accent: Rgb = CYAN;

  push(): void {
    this.rings.push({
      center: this.position.clone(),
      forward: this.forward.clone(),
      up: this.up.clone(),
      right: Vector3.Cross(this.up, this.forward).normalize(),
      halfW: this.halfW,
      halfH: this.halfH,
      s: this.s,
      accent: this.accent,
    });
  }

  straight(length: number): void {
    const steps = Math.ceil(length / 2);
    for (let i = 0; i < steps; i++) {
      this.position.addInPlace(this.forward.scale(length / steps));
      this.s += length / steps;
      this.push();
    }
  }

  /** Arc of `radius`; yaw > 0 turns right, pitch > 0 bends the nose down. */
  bend(radius: number, yaw: number, pitch: number): void {
    const angle = yaw || pitch;
    const steps = Math.ceil(Math.abs(angle) / (Math.PI / 16));
    const step = angle / steps;
    const chord = 2 * radius * Math.sin(Math.abs(step) / 2);
    for (let i = 0; i < steps; i++) {
      const axis = yaw ? this.up : Vector3.Cross(this.up, this.forward);
      const half = Quaternion.RotationAxis(axis, step / 2);
      this.rotate(half);
      this.position.addInPlace(this.forward.scale(chord));
      this.rotate(half);
      this.s += chord;
      this.push();
    }
  }

  /** Change the cross-section abruptly, which creates a flat end wall. */
  resize(halfW: number, halfH: number): void {
    this.halfW = halfW;
    this.halfH = halfH;
    this.push();
  }

  private rotate(q: Quaternion): void {
    const f = new Vector3();
    const u = new Vector3();
    this.forward.applyRotationQuaternionToRef(q, f);
    this.up.applyRotationQuaternionToRef(q, u);
    this.forward = f.normalize();
    this.up = u.normalize();
  }
}

function at(ring: Ring, x: number, y: number): Vector3 {
  return ring.center.add(ring.right.scale(x)).addInPlace(ring.up.scale(y));
}

/** Eight corners of a chamfered rectangle, counter-clockwise seen from behind. */
function outline(ring: Ring, inset = 0): Vector3[] {
  const w = ring.halfW - inset;
  const h = ring.halfH - inset;
  const c = CHAMFER;
  return [
    [-w + c, -h],
    [w - c, -h],
    [w, -h + c],
    [w, h - c],
    [w - c, h],
    [-w + c, h],
    [-w, h - c],
    [-w, -h + c],
  ].map(([x, y]) => at(ring, x!, y!));
}

/** Baked light: dim ambient plus a pool of accent colour around each neon rib. */
function lit(base: Rgb, ring: Ring, shade: number): Rgb {
  const d = Math.abs(ring.s - Math.round(ring.s / RIB_SPACING) * RIB_SPACING);
  const glow = 0.22 * Math.exp(-((d / 2.5) ** 2));
  return [0, 1, 2].map((i) => base[i]! * shade + ring.accent[i]! * glow) as unknown as Rgb;
}

/** A flat strip along the path at (x, y) offsets chosen per ring. */
function strip(
  mesh: MeshData,
  a: Ring,
  b: Ring,
  y: (r: Ring) => number,
  width: number,
  color: Rgb,
): void {
  addQuad(
    mesh,
    at(a, -width, y(a)),
    at(b, -width, y(b)),
    at(b, width, y(b)),
    at(a, width, y(a)),
    color,
    false,
  );
}

function sweep(mesh: MeshData, rings: Ring[]): void {
  const shade = mulberry32(1234);
  for (let k = 0; k + 1 < rings.length; k++) {
    const a = rings[k]!;
    const b = rings[k + 1]!;
    const pa = outline(a);
    const pb = outline(b);
    const isStep = Vector3.DistanceSquared(a.center, b.center) < 1e-6;
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const v = 0.85 + shade() * 0.3;
      const ca = lit(SIDES[i]!, a, v);
      const cb = lit(SIDES[i]!, b, v);
      addTriangle(mesh, pa[i]!, pb[i]!, pb[j]!, [ca, cb, cb]);
      addTriangle(mesh, pa[i]!, pb[j]!, pa[j]!, [ca, cb, ca]);
    }
    if (isStep) continue;
    // Cyan line = floor, orange line = ceiling: the two cues for "which way is up".
    strip(mesh, a, b, (r) => -r.halfH + INSET, 0.14, CYAN);
    strip(mesh, a, b, (r) => r.halfH - INSET, 0.14, ORANGE);
    // Dim guide lines half-way up the side walls, so a wall never looks featureless.
    const dim = a.accent.map((c) => c * 0.45) as unknown as Rgb;
    for (const side of [-1, 1]) {
      const p = (r: Ring, y: number) => at(r, side * (r.halfW - INSET), y);
      addQuad(mesh, p(a, -0.07), p(b, -0.07), p(b, 0.07), p(a, 0.07), dim, false);
    }
  }
}

/** A neon frame around the tunnel. */
function rib(mesh: MeshData, ring: Ring): void {
  const near = outline(ring, INSET);
  const inner = outline(ring, INSET + 0.18);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    addQuad(mesh, near[i]!, near[j]!, inner[j]!, inner[i]!, ring.accent, false);
  }
}

/** Arrow on the floor pointing along the path. */
function chevron(mesh: MeshData, ring: Ring): void {
  const p = (x: number, z: number) =>
    at(ring, x, -ring.halfH + INSET * 1.5).addInPlace(ring.forward.scale(z));
  for (const side of [-1, 1]) {
    addQuad(mesh, p(0, 1), p(side * 1.3, -0.2), p(side * 1.3, -0.8), p(0, 0.4), ring.accent, false);
  }
}

function cap(mesh: MeshData, ring: Ring, atStart: boolean): void {
  const p = outline(ring);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    const [b, c] = atStart ? [p[i]!, p[j]!] : [p[j]!, p[i]!];
    addTriangle(mesh, ring.center, b, c, lit(WALL, ring, i % 2 ? 0.8 : 1.1));
  }
}

/** Solid box obstacle (axes given by a ring frame), with faces pointing outwards. */
function box(
  mesh: MeshData,
  ring: Ring,
  [x, y, z]: [number, number, number],
  [hx, hy, hz]: [number, number, number],
  color: Rgb,
): void {
  const corner = (i: number) =>
    at(ring, x + (i & 1 ? hx : -hx), y + (i & 2 ? hy : -hy)).addInPlace(
      ring.forward.scale(z + (i & 4 ? hz : -hz)),
    );
  // Corner bits: 1 = +right, 2 = +up, 4 = +forward.
  const faces: [number, number, number, number, number][] = [
    [0, 2, 3, 1, 1],
    [4, 5, 7, 6, 0.9],
    [0, 4, 6, 2, 0.7],
    [1, 3, 7, 5, 0.7],
    [2, 6, 7, 3, 1.2],
    [0, 1, 5, 4, 0.5],
  ];
  for (const [a, b, c, d, v] of faces) {
    const tint = color.map((k) => k * v) as unknown as Rgb;
    addQuad(mesh, corner(a), corner(b), corner(c), corner(d), tint);
  }
}

/** Straight, right turn, straight, down a shaft, out again, into a room. */
export function buildTestLevel(): Level {
  const path = new Path();
  const quarter = Math.PI / 2;
  path.push();
  path.straight(32);
  path.accent = MAGENTA;
  path.bend(14, quarter, 0);
  path.straight(16);
  path.accent = YELLOW;
  path.bend(11, 0, quarter);
  path.straight(24);
  path.bend(11, 0, -quarter);
  path.accent = GREEN;
  path.straight(16);
  path.resize(14, 9);
  const roomStart = path.rings.length - 1;
  path.straight(36);
  path.resize(4, 3.5);
  path.accent = CYAN;
  path.straight(12);

  const rings = path.rings;
  const mesh = emptyMesh();
  sweep(mesh, rings);
  cap(mesh, rings[0]!, true);
  cap(mesh, rings[rings.length - 1]!, false);

  let nextRib = RIB_SPACING / 2;
  for (const ring of rings) {
    if (ring.s < nextRib) continue;
    rib(mesh, ring);
    chevron(mesh, ring);
    nextRib = ring.s + RIB_SPACING - 0.1;
  }

  // Room furniture: two pillars and a thin half-height panel to slide around.
  const room = rings[roomStart]!;
  box(mesh, room, [-6, 0, 12], [1.5, 9, 1.5], [0.35, 0.12, 0.4]);
  box(mesh, room, [6, 0, 24], [1.5, 9, 1.5], [0.1, 0.3, 0.4]);
  box(mesh, room, [-7, -4.5, 26], [7, 4.5, 0.1], [0.45, 0.35, 0.08]);

  return { mesh, rings, start: rings[0]!.center.add(new Vector3(0, 0, 4)) };
}
