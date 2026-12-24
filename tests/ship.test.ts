import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import { createInputState } from '../src/input/inputState';
import { makeTriangle, moveSphere, type Triangle } from '../src/sim/collision';
import { createShip, localAxis, stepShip } from '../src/sim/ship';
import { TUNING } from '../src/sim/tuning';

const DT = 1 / 120;
const level = { autoLevel: false, autoLevelStrength: 2 };

/** Two-sided wall at z = 0..thickness, as two one-sided faces. */
function thinWall(thickness: number): Triangle[] {
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const s = 50;
  return [
    // faces -z
    makeTriangle(v(-s, -s, 0), v(s, s, 0), v(s, -s, 0))!,
    makeTriangle(v(-s, -s, 0), v(-s, s, 0), v(s, s, 0))!,
    // faces +z
    makeTriangle(v(-s, -s, thickness), v(s, -s, thickness), v(s, s, thickness))!,
    makeTriangle(v(-s, -s, thickness), v(s, s, thickness), v(-s, s, thickness))!,
  ];
}

function fly(seconds: number, patch: Partial<ReturnType<typeof createInputState>>) {
  const ship = createShip();
  const input = Object.assign(createInputState(), patch);
  for (let i = 0; i < seconds / DT; i++) stepShip(ship, input, level, [], DT);
  return { ship, input };
}

describe('flight', () => {
  it('maps input to the expected directions', () => {
    expect(fly(1, { moveZ: 1 }).ship.position.z).toBeGreaterThan(5);
    expect(fly(1, { moveX: 1 }).ship.position.x).toBeGreaterThan(5);
    expect(fly(1, { moveY: 1 }).ship.position.y).toBeGreaterThan(5);
    expect(localAxis(fly(0.3, { yaw: 1 }).ship.orientation, 0, 0, 1).x).toBeGreaterThan(0.3);
    expect(localAxis(fly(0.3, { pitch: 1 }).ship.orientation, 0, 0, 1).y).toBeGreaterThan(0.3);
    expect(localAxis(fly(0.3, { roll: 1 }).ship.orientation, 0, 1, 0).x).toBeGreaterThan(0.3);
  });

  it('caps diagonal speed and damps to a stop', () => {
    const { ship, input } = fly(3, { moveX: 1, moveY: 1, moveZ: 1 });
    expect(ship.velocity.length()).toBeLessThanOrEqual(TUNING.maxSpeed + 1e-6);
    input.moveX = input.moveY = input.moveZ = 0;
    for (let i = 0; i < 3 / DT; i++) stepShip(ship, input, level, [], DT);
    expect(ship.velocity.length()).toBeLessThan(0.05);
  });

  it('applies the whole look delta despite smoothing', () => {
    const { ship } = fly(1, { lookYaw: Math.PI / 2 });
    expect(localAxis(ship.orientation, 0, 0, 1).x).toBeCloseTo(1, 3);
  });

  it('auto-levels roll, but not when looking straight up', () => {
    const options = { autoLevel: true, autoLevelStrength: 3 };
    const settle = (pitch: number) => {
      const ship = createShip();
      const input = createInputState();
      input.lookPitch = pitch;
      for (let i = 0; i < 1 / DT; i++) stepShip(ship, input, level, [], DT);
      input.roll = 1;
      for (let i = 0; i < 0.4 / DT; i++) stepShip(ship, input, level, [], DT);
      input.roll = 0;
      for (let i = 0; i < 1 / DT; i++) stepShip(ship, input, level, [], DT);
      const before = localAxis(ship.orientation, 1, 0, 0);
      for (let i = 0; i < 3 / DT; i++) stepShip(ship, input, options, [], DT);
      return { before, ship };
    };
    const flat = settle(0).ship;
    expect(localAxis(flat.orientation, 1, 0, 0).y).toBeCloseTo(0, 2);
    expect(localAxis(flat.orientation, 0, 1, 0).y).toBeGreaterThan(0.99);
    const steep = settle(Math.PI / 2);
    expect(localAxis(steep.ship.orientation, 1, 0, 0).subtract(steep.before).length()).toBeLessThan(
      1e-4,
    );
  });
});

describe('collision', () => {
  it('does not tunnel through a thin wall at high speed', () => {
    for (const thickness of [0.01, 0.2]) {
      for (const speed of [16, 100, 800]) {
        const pos = new Vector3(0.3, 0.2, -5);
        const vel = new Vector3(0, 0, speed);
        for (let i = 0; i < 240; i++) {
          vel.z = speed;
          moveSphere(thinWall(thickness), pos, vel, 0.8, DT);
        }
        expect(pos.z).toBeCloseTo(-0.8, 3);
      }
    }
  });

  it('slides along a wall instead of sticking', () => {
    const pos = new Vector3(0, 0, -2);
    const vel = new Vector3(8, 0, 8);
    for (let i = 0; i < 120; i++) moveSphere(thinWall(0.2), pos, vel, 0.8, DT);
    expect(pos.z).toBeCloseTo(-0.8, 3);
    expect(pos.x).toBeCloseTo(8, 1);
    expect(vel.z).toBeCloseTo(0, 5);
    vel.set(0, 0, -8);
    moveSphere(thinWall(0.2), pos, vel, 0.8, DT);
    expect(pos.z).toBeLessThan(-0.8);
  });
});
