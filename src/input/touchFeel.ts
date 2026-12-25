/** Pure response curves for the simple touch controls. */

/** How far past the rim (in stick radii) the thumb must go to lock forward flight. */
export const LOCK_REACH = 1.4;

/** Stick offset in radii to a move command: a calm centre and straight lines that stay straight. */
export function stickResponse(x: number, y: number): { x: number; y: number } {
  const length = Math.hypot(x, y);
  if (length < 0.12) return { x: 0, y: 0 };
  // Full speed a little before the rim, so the thumb need not be exact.
  const power = Math.min(1, (length - 0.12) / 0.68);
  const snap = (v: number) => Math.sign(v) * Math.max(0, (Math.abs(v) - 0.2) / 0.8);
  const sx = snap(x / length);
  const sy = snap(y / length);
  const s = Math.hypot(sx, sy);
  return { x: (sx / s) * power, y: (sy / s) * power };
}

/** Pulled well past the rim and mostly forward (up on the screen). */
export function wantsLock(x: number, y: number): boolean {
  return -y >= LOCK_REACH && Math.abs(x) < -y * 0.6;
}

/** Look gain by finger speed in px/ms: slow stays exact, a quick swipe turns much further. */
export function lookGain(speed: number): number {
  return 1 + Math.min(2, Math.max(0, speed - 0.3) * 1.8);
}
