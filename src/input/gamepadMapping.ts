import type { InputState } from './inputState';

export const DEADZONE = 0.15;

/** Radial dead zone, rescaled so motion starts from zero at its edge. */
export function deadzone(x: number, y: number, zone = DEADZONE): [number, number] {
  const m = Math.hypot(x, y);
  if (m <= zone) return [0, 0];
  const scaled = Math.min(1, (m - zone) / (1 - zone));
  return [(x / m) * scaled, (y / m) * scaled];
}

export interface PadSnapshot {
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
}

/** Standard mapping: RT/LT = up/down, LB/RB = roll, A = fire, B = secondary. */
export function mapGamepad(pad: PadSnapshot, out: InputState): void {
  const [mx, my] = deadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
  const [lx, ly] = deadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
  // Squared response: fine aim near the centre, full rate at the rim.
  const curve = Math.hypot(lx, ly);
  const value = (i: number) => pad.buttons[i]?.value ?? 0;
  const pressed = (i: number) => (pad.buttons[i]?.pressed ? 1 : 0);
  out.moveX = mx;
  out.moveZ = my === 0 ? 0 : -my;
  out.moveY = value(7) - value(6);
  out.yaw = lx * curve;
  out.pitch = ly === 0 ? 0 : -ly * curve;
  out.roll = pressed(5) - pressed(4);
  out.fire = pressed(0) === 1;
  out.fire2 = pressed(1) === 1;
}
