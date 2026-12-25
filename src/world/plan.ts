import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { makeTriangle, type Triangle } from '../sim/collision';
import { at, CHAMFER, outline, Path, TUNNEL, type Ring, type Room, type Zone } from './path';

export type SolidKind = 'pillar' | 'barrier' | 'crate' | 'beam';

/** Box obstacle in a ring's frame. Used for both collision and drawing. */
export interface Solid {
  kind: SolidKind;
  zone: Zone;
  center: Vector3;
  /** Unit axes (right, up, forward) and the half size along each. */
  axes: [Vector3, Vector3, Vector3];
  half: [number, number, number];
}

/** A side tunnel leaving a room through its right (+1) or left (-1) wall. */
export interface Opening {
  room: Room;
  side: 1 | -1;
  /** Centre of the hole, measured from the start of the room. */
  z: number;
}

export interface Section {
  path: Path;
  /** Side tunnels start at a hole; everything else is closed by an end wall. */
  opening: Opening | null;
}

export type DoorKind = 'red' | 'blue' | 'boss' | 'exit';

export interface DoorSpec {
  kind: DoorKind;
  ring: Ring;
}

/** Collects everything the level is made of. */
export class Plan {
  readonly sections: Section[] = [];
  readonly solids: Solid[] = [];
  readonly doors: DoorSpec[] = [];

  main(zone: Zone): Path {
    const path = new Path(zone);
    this.sections.push({ path, opening: null });
    return path;
  }

  branch(room: Room, side: 1 | -1, z: number, zone: Zone): Path {
    const { ring } = room;
    const position = at(ring, side * ring.halfW, 0, z);
    const path = new Path(zone, position, ring.right.scale(side), ring.up.clone());
    this.sections.push({ path, opening: { room, side, z } });
    return path;
  }

  solid(
    room: { ring: Ring },
    kind: SolidKind,
    [x, y, z]: [number, number, number],
    half: [number, number, number],
  ): void {
    const { ring } = room;
    const axes: Solid['axes'] = [ring.right, ring.up, ring.forward];
    this.solids.push({ kind, zone: ring.zone, center: at(ring, x, y, z), axes, half });
  }

  /** A door across the tunnel at the last ring laid so far. */
  door(path: Path, kind: DoorKind): void {
    this.doors.push({ kind, ring: path.rings[path.rings.length - 1]! });
  }
}

function add(out: Triangle[], a: Vector3, b: Vector3, c: Vector3): void {
  const t = makeTriangle(a, b, c);
  if (t) out.push(t);
}

/** Add a triangle, flipped if needed so it faces along `normal`. */
function addFacing(out: Triangle[], a: Vector3, b: Vector3, c: Vector3, normal: Vector3): void {
  const t = makeTriangle(a, b, c);
  if (!t) return;
  if (Vector3.Dot(t.n, normal) < 0) add(out, a, c, b);
  else out.push(t);
}

/** The room's side wall around a hole: matching corners of the hole and of the wall. */
export function openingRims(o: Opening): { inner: Vector3[]; outer: Vector3[]; normal: Vector3 } {
  const { ring, length } = o.room;
  const { halfW: w, halfH: h } = TUNNEL;
  const c = CHAMFER;
  const top = ring.halfH - CHAMFER;
  const p = (z: number, y: number) => at(ring, o.side * ring.halfW, y, z);
  const inner = [
    p(o.z - w + c, -h),
    p(o.z + w - c, -h),
    p(o.z + w, -h + c),
    p(o.z + w, h - c),
    p(o.z + w - c, h),
    p(o.z - w + c, h),
    p(o.z - w, h - c),
    p(o.z - w, -h + c),
  ];
  const outer = [
    p(0, -top),
    p(length, -top),
    p(length, -top),
    p(length, top),
    p(length, top),
    p(0, top),
    p(0, top),
    p(0, -top),
  ];
  return { inner, outer, normal: ring.right.scale(-o.side) };
}

/** Is side wall `side` between rings k and k+1 replaced by an opening? */
export function isOpen(openings: readonly Opening[], path: Path, k: number, side: 1 | -1): boolean {
  return openings.some(
    (o) => o.room.path === path && o.side === side && k >= o.room.from && k < o.room.to,
  );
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

export function collisionOf(plan: Plan): Triangle[] {
  const out: Triangle[] = [];
  const openings = plan.sections.flatMap((s) => (s.opening ? [s.opening] : []));
  for (const { path, opening } of plan.sections) {
    const { rings } = path;
    for (let k = 0; k + 1 < rings.length; k++) {
      const pa = outline(rings[k]!);
      const pb = outline(rings[k + 1]!);
      for (let i = 0; i < 8; i++) {
        if (i === 2 && isOpen(openings, path, k, 1)) continue;
        if (i === 6 && isOpen(openings, path, k, -1)) continue;
        const j = (i + 1) % 8;
        add(out, pa[i]!, pb[i]!, pb[j]!);
        add(out, pa[i]!, pb[j]!, pa[j]!);
      }
    }
    if (!opening) cap(out, rings[0]!, 1);
    cap(out, rings[rings.length - 1]!, -1);
  }
  for (const o of openings) {
    const { inner, outer, normal } = openingRims(o);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      addFacing(out, inner[i]!, outer[i]!, outer[j]!, normal);
      addFacing(out, inner[i]!, outer[j]!, inner[j]!, normal);
    }
  }
  for (const s of plan.solids) boxTriangles(out, s);
  return out;
}

function cap(out: Triangle[], ring: Ring, facing: 1 | -1): void {
  const p = outline(ring);
  const normal = ring.forward.scale(facing);
  for (let i = 0; i < 8; i++) addFacing(out, ring.center, p[i]!, p[(i + 1) % 8]!, normal);
}

export const DOOR_HALF = 0.3;

/** Both faces of a closed door. */
export function doorTriangles(ring: Ring): Triangle[] {
  const out: Triangle[] = [];
  for (const facing of [-1, 1] as const) {
    const center = at(ring, 0, 0, facing * DOOR_HALF);
    cap(out, { ...ring, center }, facing);
  }
  return out;
}
