import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { expect, it } from 'vitest';
import { mulberry32 } from '../src/core/rng';
import { lookRotation } from '../src/sim/orient';
import { localAxis } from '../src/sim/ship';

it('lookRotation points +z along the direction and keeps up upwards', () => {
  const rng = mulberry32(3);
  for (let i = 0; i < 50; i++) {
    const dir = new Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
    const q = lookRotation(dir);
    expect(Vector3.Distance(localAxis(q, 0, 0, 1), dir)).toBeLessThan(1e-6);
    expect(localAxis(q, 0, 1, 0).y).toBeGreaterThan(0);
  }
  for (const y of [-1, 1]) {
    const dir = new Vector3(0, y, 0);
    expect(Vector3.Distance(localAxis(lookRotation(dir), 0, 0, 1), dir)).toBeLessThan(1e-6);
  }
});
