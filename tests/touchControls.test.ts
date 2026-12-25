import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import { createInputState } from '../src/input/inputState';
import { tiltToLook } from '../src/input/tilt';
import { lookGain, stickResponse, wantsLock } from '../src/input/touchFeel';
import { Assist } from '../src/sim/assist';
import type { Target } from '../src/sim/health';
import { createShip } from '../src/sim/ship';

describe('stick', () => {
  it('rests in the centre, keeps a sloppy forward straight and allows diagonals', () => {
    expect(stickResponse(0.05, -0.08)).toEqual({ x: 0, y: 0 });
    const forward = stickResponse(0.15, -0.95);
    expect(forward.x).toBeCloseTo(0);
    expect(forward.y).toBeCloseTo(-1);
    const diagonal = stickResponse(0.7, -0.7);
    expect(diagonal.x).toBeCloseTo(-diagonal.y);
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(1);
  });

  it('locks only when pulled far forward', () => {
    expect(wantsLock(0.2, -1.6)).toBe(true);
    expect(wantsLock(0, -1)).toBe(false);
    expect(wantsLock(1.5, -1.6)).toBe(false);
    expect(wantsLock(0, 1.6)).toBe(false);
  });

  it('turns further for a quick swipe only', () => {
    expect(lookGain(0.1)).toBe(1);
    expect(lookGain(5)).toBe(3);
  });
});

describe('tilt', () => {
  const RAD = Math.PI / 180;
  it('works like a window in both landscape directions', () => {
    // Top of the phone to the left (angle 90): its long axis points left, its short axis up.
    expect(tiltToLook(-41.5, 0, 90).yaw / RAD).toBeCloseTo(40);
    expect(tiltToLook(0, -41.5, 90).pitch / RAD).toBeCloseTo(40);
    // The other way round (270) every sign flips.
    expect(tiltToLook(41.5, 0, 270).yaw / RAD).toBeCloseTo(40);
    expect(tiltToLook(0, 41.5, 270).pitch / RAD).toBeCloseTo(40);
  });

  it('ignores a trembling hand', () => {
    expect(tiltToLook(1, -1, 90)).toEqual({ yaw: 0, pitch: 0 });
  });
});

describe('assist', () => {
  const DT = 1 / 120;
  const on = { autoFire: true, aimAssist: true };
  const setup = (x: number) => {
    const ship = createShip(Vector3.Zero());
    const target: Target = {
      position: new Vector3(x, 0, 20),
      velocity: Vector3.Zero(),
      radius: 1,
      health: 50,
      maxHealth: 50,
      armored: false,
      lockable: true,
      team: 'enemy',
      sinceHit: 0,
      onDamage: () => {},
    };
    return { ship, target, assist: new Assist(), input: createInputState() };
  };

  it('fires on target, not beside it, and never without a target', () => {
    const { ship, target, assist, input } = setup(0);
    assist.step(ship, input, target, 100, on, DT);
    expect(assist.fire).toBe(true);
    target.position.x = 4;
    assist.step(ship, input, target, 100, on, DT);
    expect(assist.fire).toBe(false);
    assist.step(ship, input, null, 100, on, DT);
    expect(assist.fire).toBe(false);
    target.position.x = 0;
    assist.step(ship, input, target, 100, { ...on, autoFire: false }, DT);
    expect(assist.fire).toBe(false);
  });

  it('waits for energy instead of stuttering when empty', () => {
    const { ship, target, assist, input } = setup(0);
    const fires = (energy: number) => {
      assist.step(ship, input, target, energy, on, DT);
      return assist.fire;
    };
    expect([fires(100), fires(1), fires(15), fires(40)]).toEqual([true, false, false, true]);
  });

  it('draws the sight in, and lets go when the player looks away', () => {
    const { ship, target, assist, input } = setup(3);
    assist.step(ship, input, target, 100, on, DT);
    expect(input.lookYaw).toBeGreaterThan(0);
    input.lookYaw = -0.02;
    assist.step(ship, input, target, 100, on, DT);
    expect(input.lookYaw).toBe(-0.02);
    input.lookYaw = 0;
    assist.step(ship, input, target, 100, on, DT);
    expect(input.lookYaw).toBe(0);
  });
});
