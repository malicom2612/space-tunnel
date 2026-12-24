import { describe, expect, it } from 'vitest';
import { FixedStepper } from '../src/core/loop';

describe('FixedStepper', () => {
  it('runs the same number of steps at any frame rate', () => {
    const count = (fps: number) => {
      let steps = 0;
      const stepper = new FixedStepper(() => steps++, 1 / 120);
      for (let i = 0; i < fps * 2; i++) stepper.advance(1 / fps);
      return steps;
    };
    for (const fps of [30, 60, 144]) expect(Math.abs(count(fps) - 240)).toBeLessThanOrEqual(1);
  });

  it('clamps long stalls', () => {
    let steps = 0;
    new FixedStepper(() => steps++, 0.05).advance(10);
    expect(steps).toBeLessThanOrEqual(5);
  });
});
