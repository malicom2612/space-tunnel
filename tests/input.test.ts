import { describe, expect, it } from 'vitest';
import { deadzone, mapGamepad } from '../src/input/gamepadMapping';
import { createInputState } from '../src/input/inputState';
import { applyLookOptions } from '../src/input/options';

const pad = (axes: number[], down: number[] = []) => ({
  axes,
  buttons: Array.from({ length: 16 }, (_, i) => ({
    pressed: down.includes(i),
    value: down.includes(i) ? 1 : 0,
  })),
});

describe('gamepad mapping', () => {
  it('ignores stick drift and reaches full scale', () => {
    expect(deadzone(0.1, -0.08)).toEqual([0, 0]);
    expect(deadzone(1, 0)[0]).toBeCloseTo(1);
  });

  it('maps sticks, triggers, bumpers and fire', () => {
    const s = createInputState();
    mapGamepad(pad([0, -1, 1, 0], [7, 4, 0]), s);
    expect(s).toMatchObject({ moveZ: 1, yaw: 1, moveY: 1, roll: -1, fire: true, pitch: 0 });
    mapGamepad(pad([0, 0, 0, -1], [6, 5]), s);
    expect(s).toMatchObject({ moveZ: 0, pitch: 1, moveY: -1, roll: 1, fire: false });
    mapGamepad(pad([0, 0, 0, 0], [1]), s);
    expect(s).toMatchObject({ fire: false, fire2: true });
  });
});

describe('look options', () => {
  it('applies sensitivity and inversion', () => {
    const s = Object.assign(createInputState(), { lookYaw: 1, lookPitch: 1, pitch: 1, roll: 1 });
    applyLookOptions(s, { sensitivity: 2, invertY: true, invertRoll: true });
    expect(s).toMatchObject({ lookYaw: 2, lookPitch: -2, pitch: -2, roll: -1 });
  });
});
