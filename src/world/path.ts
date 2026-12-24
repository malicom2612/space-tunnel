import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';

export type Rgb = readonly [number, number, number];

/** Look of one stretch of the level. Colours are linear light. */
export interface Zone {
  /** Shown on the HUD when entering. */
  name: string;
  /** The one lead colour: neon, light and HUD map. */
  accent: Rgb;
  /** What distance fades into. */
  fog: Rgb;
  /** Neutral work lamps between the neon frames. */
  lamp: Rgb;
}

const zone = (name: string, accent: Rgb, fog: Rgb, lamp: Rgb): Zone => ({
  name,
  accent,
  fog,
  lamp,
});

export const ZONES = {
  maintenance: zone('Maintenance corridor', [0.05, 0.75, 1], [0.004, 0.02, 0.032], [0.75, 0.9, 1]),
  coolant: zone('Coolant ring', [1, 0.08, 0.6], [0.028, 0.005, 0.028], [0.85, 0.75, 1]),
  reactor: zone('Reactor shaft', [1, 0.55, 0.05], [0.036, 0.016, 0.004], [1, 0.8, 0.55]),
  hangar: zone('Hangar', [0.12, 1, 0.4], [0.006, 0.024, 0.018], [0.85, 0.95, 1]),
  gate: zone('Exit gate', [0.05, 0.75, 1], [0.004, 0.02, 0.032], [0.75, 0.9, 1]),
} as const;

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
  zone: Zone;
}

export const CHAMFER = 1.2;

/** A turtle that lays rings: it goes forward, turns and pitches, and keeps its own up. */
export class Path {
  readonly rings: Ring[] = [];
  private position = Vector3.Zero();
  private forward = Vector3.Forward();
  private up = Vector3.Up();
  private s = 0;
  halfW = 4;
  halfH = 3.5;
  zone: Zone = ZONES.maintenance;

  push(): void {
    this.rings.push({
      center: this.position.clone(),
      forward: this.forward.clone(),
      up: this.up.clone(),
      right: Vector3.Cross(this.up, this.forward).normalize(),
      halfW: this.halfW,
      halfH: this.halfH,
      s: this.s,
      zone: this.zone,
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

/** Point in a ring's frame: x right, y up, z forward. */
export function at(ring: Ring, x: number, y: number, z = 0): Vector3 {
  return ring.center
    .add(ring.right.scale(x))
    .addInPlace(ring.up.scale(y))
    .addInPlace(ring.forward.scale(z));
}

/** Eight corners of a chamfered rectangle, counter-clockwise seen from behind. */
export function outline2d(ring: Ring, inset = 0): [number, number][] {
  const w = ring.halfW - inset;
  const h = ring.halfH - inset;
  // Keeps the chamfer faces parallel to the wall when inset.
  const c = CHAMFER - inset * (2 - Math.SQRT2);
  return [
    [-w + c, -h],
    [w - c, -h],
    [w, -h + c],
    [w, h - c],
    [w - c, h],
    [-w + c, h],
    [-w, h - c],
    [-w, -h + c],
  ];
}

export function outline(ring: Ring, inset = 0): Vector3[] {
  return outline2d(ring, inset).map(([x, y]) => at(ring, x, y));
}

export const isStep = (a: Ring, b: Ring) => Vector3.DistanceSquared(a.center, b.center) < 1e-6;
