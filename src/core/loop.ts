export const SIM_DT = 1 / 120;
const MAX_FRAME = 0.25;

/**
 * Fixed-timestep accumulator. `advance` runs zero or more simulation steps and
 * returns the interpolation factor (0..1) between the last two states.
 */
export class FixedStepper {
  private acc = 0;

  constructor(
    private readonly step: (dt: number) => void,
    readonly dt: number = SIM_DT,
  ) {}

  advance(frameSeconds: number): number {
    // Clamp so a long stall (tab switch, GC) does not cause a catch-up spiral.
    this.acc += Math.min(Math.max(frameSeconds, 0), MAX_FRAME);
    while (this.acc >= this.dt) {
      this.step(this.dt);
      this.acc -= this.dt;
    }
    return this.acc / this.dt;
  }

  reset(): void {
    this.acc = 0;
  }
}
