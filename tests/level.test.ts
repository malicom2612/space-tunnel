import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/core/rng';
import { createInputState } from '../src/input/inputState';
import { closestPoint, raycast } from '../src/sim/collision';
import { createShip, stepShip } from '../src/sim/ship';
import { TUNING } from '../src/sim/tuning';
import { buildTestLevel } from '../src/world/testLevel';

const level = buildTestLevel();
const { triangles } = level.mesh;

const clearance = (p: Vector3) =>
  Math.min(...triangles.map((t) => Vector3.Distance(p, closestPoint(p, t))));

describe('test level', () => {
  it('is deterministic', () => {
    expect(buildTestLevel().mesh.positions).toEqual(level.mesh.positions);
  });

  it('is sealed: every ray from the path hits a front face', () => {
    const rng = mulberry32(99);
    for (const ring of level.rings) {
      // Offset a little so rays do not start exactly on an end cap or a step.
      const origin = ring.center.add(ring.forward.scale(0.3)).add(ring.right.scale(0.21));
      if (ring === level.rings.at(-1)) continue;
      for (let i = 0; i < 12; i++) {
        const dir = new Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
        expect(raycast(triangles, origin, dir, 500)).not.toBeNull();
      }
    }
  });

  it('can be flown end to end without leaving the tunnel', () => {
    const ship = createShip(level.start);
    const input = createInputState();
    const options = { autoLevel: false, autoLevelStrength: 0 };
    let next = 1;
    // Autopilot: thrust straight at the next ring centre.
    for (let step = 0; step < 120 * 60 && next < level.rings.length - 1; step++) {
      const to = level.rings[next]!.center.subtract(ship.position);
      if (to.length() < 2.5) {
        next++;
        continue;
      }
      // Orientation stays identity, so ship axes are world axes.
      to.normalize().scaleInPlace(0.6);
      input.moveX = to.x;
      input.moveY = to.y;
      input.moveZ = to.z;
      stepShip(ship, input, options, triangles, 1 / 120);
      if (step % 30 === 0) {
        expect(clearance(ship.position)).toBeGreaterThan(TUNING.shipRadius * 0.7);
      }
    }
    expect(next).toBe(level.rings.length - 1);
  });

  it('keeps the ship inside when rammed into walls at speed', () => {
    const rng = mulberry32(5);
    const ship = createShip(level.start);
    const input = createInputState();
    for (let step = 0; step < 120 * 40; step++) {
      if (step % 90 === 0) {
        input.moveX = rng() * 2 - 1;
        input.moveY = rng() * 2 - 1;
        input.moveZ = rng() * 2 - 1;
        input.yaw = rng() * 2 - 1;
        input.pitch = rng() * 2 - 1;
      }
      stepShip(ship, input, { autoLevel: true, autoLevelStrength: 2 }, triangles, 1 / 120);
      if (step % 60 === 0) {
        expect(clearance(ship.position)).toBeGreaterThan(TUNING.shipRadius * 0.7);
        const toPath = Math.min(
          ...level.rings.map((r) => Vector3.Distance(r.center, ship.position)),
        );
        expect(toPath).toBeLessThan(20);
      }
    }
  });
});
