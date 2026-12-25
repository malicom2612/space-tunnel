/**
 * Pure maths of steering by tilt. Sideways sets how fast to turn, so a full circle is possible.
 * Up and down sets where to look, so a small tilt stays a small look.
 */

export type Vec = [x: number, y: number, z: number];

const RAD = Math.PI / 180;
/** Degrees around the resting position that do nothing. */
const DEAD = 1.8;
/** Degrees for the full turn rate at sensitivity 1. */
const FULL = 13;
const CURVE = 1.25;
/** Degrees of tilt to look at the steepest angle, and that angle in radians. */
const CLIMB_FULL = 18;
export const CLIMB_MAX = 85 * RAD;
const CLIMB_CURVE = 1.2;
/** Degrees around the resting position in which slowly sinking hands are followed. */
const FOLLOW_SIDE = 1.8;
const FOLLOW_BACK = 1.2;

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normal = (v: Vec): Vec => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/**
 * Which way is up, seen from the screen (right, top, towards the player), from the angles of
 * a deviceorientation event. The compass angle is not needed, so nothing drifts.
 */
export function upOnScreen(beta: number, gamma: number, angle: number): Vec {
  const b = beta * RAD;
  const g = gamma * RAD;
  const a = angle * RAD;
  const x = -Math.cos(b) * Math.sin(g);
  const y = Math.sin(b);
  const z = Math.cos(b) * Math.cos(g);
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z];
}

/** Degrees tilted from the resting position: + right side lower, + top edge towards the player. */
export function tiltFrom(rest: Vec, up: Vec): { side: number; back: number } {
  const along = rest[0];
  // Lying on one side the screen's right is vertical; turning like a wheel still works there.
  const right =
    Math.abs(along) < 0.9
      ? normal([1 - rest[0] * along, -rest[1] * along, -rest[2] * along])
      : normal(cross(rest, [0, 0, 1]));
  const away = cross(right, rest);
  const level = dot(up, rest);
  return {
    side: -Math.atan2(dot(up, right), level) / RAD,
    back: -Math.atan2(dot(up, away), level) / RAD,
  };
}

/** Sideways tilt in degrees to a turn rate, -1..1. */
export function turnFrom(side: number, sensitivity: number): number {
  const size = Math.max(0, Math.abs(side) - DEAD);
  const share = Math.min(1, (size * sensitivity) / (FULL - DEAD));
  return Math.sign(side) * share ** CURVE;
}

/** Tilt towards (+) or away from the player in degrees to an angle above the horizon. */
export function climbFrom(back: number, sensitivity: number): number {
  const share = Math.min(1, (Math.abs(back) * sensitivity) / CLIMB_FULL);
  return Math.sign(back) * share ** CLIMB_CURVE * CLIMB_MAX;
}

/** Learns how the player holds the phone and measures from there. */
export class TiltCentre {
  private rest: Vec | null = null;
  private sum: Vec = [0, 0, 0];
  private count = 0;
  private since = 0;
  private last = 0;

  /** Forget the resting position; the next moments set a new one. */
  reset(): void {
    this.rest = null;
    this.sum = [0, 0, 0];
    this.count = 0;
  }

  /** `now` in ms. Null while still learning. */
  measure(up: Vec, now: number): { side: number; back: number } | null {
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (!this.rest) {
      if (this.count === 0) this.since = now;
      this.sum = [this.sum[0] + up[0], this.sum[1] + up[1], this.sum[2] + up[2]];
      this.count++;
      if (this.count < 5 || now - this.since < 500) return null;
      this.rest = normal(this.sum);
    }
    const tilt = tiltFrom(this.rest, up);
    // Hands sink slowly. Follow that, but only around the centre.
    if (Math.abs(tilt.side) < FOLLOW_SIDE && Math.abs(tilt.back) < FOLLOW_BACK) {
      const k = dt / 10;
      const [x, y, z] = this.rest;
      this.rest = normal([x + (up[0] - x) * k, y + (up[1] - y) * k, z + (up[2] - z) * k]);
    }
    return tilt;
  }
}
