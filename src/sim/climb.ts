import type { InputState } from '../input/inputState';
import { localAxis, type Ship } from './ship';
import { TUNING } from './tuning';

/** How fast the view follows the phone (1/s). */
const FOLLOW = 14;
/** How fast it returns to exactly the phone's angle after a drag or the aim help moved it (1/s). */
const SETTLE = 0.9;
/** Seconds after a drag before that starts. */
const REST = 1.2;

/**
 * Looks up and down by angle: the tilt of the phone says where to look, not how fast to turn.
 * So a small tilt looks up a little and stops there, and level is always the horizon.
 */
export class Climb {
  private before: number | null = null;
  /** Radians still to turn. */
  private pending = 0;
  private rest = 0;

  reset(): void {
    this.before = null;
    this.pending = 0;
  }

  /** Turns `input.climb` into a turn rate. `busy` while the aim help holds a target. */
  step(ship: Ship, input: InputState, busy: boolean, dt: number): void {
    const { climb } = input;
    if (climb === null) {
      this.reset();
      return;
    }
    this.rest = Math.abs(input.lookPitch) > 1e-4 ? REST : Math.max(0, this.rest - dt);
    this.pending += climb - (this.before ?? climb);
    this.before = climb;
    if (!busy && this.rest === 0) {
      const now = Math.asin(Math.max(-1, Math.min(1, localAxis(ship.orientation, 0, 0, 1).y)));
      this.pending += (climb - now - this.pending) * (1 - Math.exp(-SETTLE * dt));
    }
    const rate = Math.max(-TUNING.turnRate, Math.min(TUNING.turnRate, this.pending * FOLLOW));
    this.pending -= rate * dt;
    input.pitch = rate / TUNING.turnRate;
  }
}
