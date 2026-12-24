import { describe, expect, it } from 'vitest';
import { mulberry32, randomRange } from '../src/core/rng';

const take = (seed: number, n: number) => {
  const rng = mulberry32(seed);
  return Array.from({ length: n }, rng);
};

describe('mulberry32', () => {
  it('is deterministic for a seed', () => {
    expect(take(42, 20)).toEqual(take(42, 20));
  });

  it('differs between seeds', () => {
    expect(take(1, 5)).not.toEqual(take(2, 5));
  });

  it('stays in [0, 1) with a sensible mean', () => {
    const values = take(7, 10000);
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(values.reduce((a, b) => a + b, 0) / values.length).toBeCloseTo(0.5, 1);
  });

  it('randomRange respects bounds', () => {
    const rng = mulberry32(3);
    for (let i = 0; i < 100; i++) {
      const v = randomRange(rng, -2, 5);
      expect(v).toBeGreaterThanOrEqual(-2);
      expect(v).toBeLessThan(5);
    }
  });
});
