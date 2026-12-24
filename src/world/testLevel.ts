import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { makeTriangle, type Triangle } from '../sim/collision';
import { at, outline, Path, ZONES, type Ring } from './path';

export type SolidKind = 'pillar' | 'barrier' | 'crate' | 'beam';

/** Box obstacle in a ring's frame. Used for both collision and drawing. */
export interface Solid {
  kind: SolidKind;
  center: Vector3;
  /** Unit axes (right, up, forward) and the half size along each. */
  axes: [Vector3, Vector3, Vector3];
  half: [number, number, number];
}

export interface Level {
  /** Collision only; what you see is built by levelVisual.ts from rings and solids. */
  triangles: Triangle[];
  rings: Ring[];
  solids: Solid[];
  start: Vector3;
}

function add(out: Triangle[], a: Vector3, b: Vector3, c: Vector3): void {
  const t = makeTriangle(a, b, c);
  if (t) out.push(t);
}

function sweep(out: Triangle[], rings: Ring[]): void {
  for (let k = 0; k + 1 < rings.length; k++) {
    const pa = outline(rings[k]!);
    const pb = outline(rings[k + 1]!);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      add(out, pa[i]!, pb[i]!, pb[j]!);
      add(out, pa[i]!, pb[j]!, pa[j]!);
    }
  }
}

function cap(out: Triangle[], ring: Ring, atStart: boolean): void {
  const p = outline(ring);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    if (atStart) add(out, ring.center, p[i]!, p[j]!);
    else add(out, ring.center, p[j]!, p[i]!);
  }
}

function solid(
  ring: Ring,
  kind: SolidKind,
  [x, y, z]: [number, number, number],
  half: [number, number, number],
): Solid {
  return { kind, center: at(ring, x, y, z), axes: [ring.right, ring.up, ring.forward], half };
}

function boxTriangles(out: Triangle[], s: Solid): void {
  const corner = (i: number) =>
    s.axes.reduce(
      (p, axis, k) => p.add(axis.scale(i & (1 << k) ? s.half[k]! : -s.half[k]!)),
      s.center,
    );
  // Corner bits: 1 = +right, 2 = +up, 4 = +forward. Faces point outwards.
  const faces = [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 4, 6, 2],
    [1, 3, 7, 5],
    [2, 6, 7, 3],
    [0, 1, 5, 4],
  ] as const;
  for (const [a, b, c, d] of faces) {
    add(out, corner(a), corner(b), corner(c));
    add(out, corner(a), corner(c), corner(d));
  }
}

/** Corridor, coolant bend, corridor, reactor shaft, hangar, exit gate. */
export function buildTestLevel(): Level {
  const path = new Path();
  const quarter = Math.PI / 2;
  path.push();
  path.straight(32);
  path.zone = ZONES.coolant;
  path.bend(14, quarter, 0);
  path.straight(16);
  path.zone = ZONES.reactor;
  path.bend(11, 0, quarter);
  path.straight(24);
  path.bend(11, 0, -quarter);
  path.zone = ZONES.hangar;
  path.straight(16);
  path.resize(14, 9);
  const room = path.rings[path.rings.length - 1]!;
  path.straight(36);
  path.resize(4, 3.5);
  path.zone = ZONES.gate;
  path.straight(12);

  const solids = [
    solid(room, 'pillar', [-6, 0, 12], [1.5, 9, 1.5]),
    solid(room, 'pillar', [6, 0, 24], [1.5, 9, 1.5]),
    solid(room, 'barrier', [-7, -4.5, 26], [7, 4.5, 0.1]),
    solid(room, 'crate', [10.5, -7.4, 8], [1.6, 1.6, 2.4]),
    solid(room, 'crate', [10.3, -4.7, 7.6], [1.1, 1.1, 1.5]),
    solid(room, 'crate', [7.2, -7.8, 9.4], [1.2, 1.2, 1.2]),
    solid(room, 'crate', [-10.5, -7.4, 31.5], [1.8, 1.6, 1.8]),
    solid(room, 'beam', [0, 7.9, 7], [14, 0.4, 0.4]),
    solid(room, 'beam', [0, 7.9, 18], [14, 0.4, 0.4]),
    solid(room, 'beam', [0, 7.9, 29], [14, 0.4, 0.4]),
  ];

  const { rings } = path;
  const triangles: Triangle[] = [];
  sweep(triangles, rings);
  cap(triangles, rings[0]!, true);
  cap(triangles, rings[rings.length - 1]!, false);
  for (const s of solids) boxTriangles(triangles, s);
  return { triangles, rings, solids, start: at(rings[0]!, 0, 0, 4) };
}
