import { describe, expect, it } from 'vitest';
import { createInputState } from '../src/input/inputState';
import { Climb } from '../src/sim/climb';
import { TriangleGrid } from '../src/sim/collision';
import { createShip, localAxis, stepShip } from '../src/sim/ship';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/core/settings';
import {
  climbFrom,
  TiltCentre,
  tiltFrom,
  turnFrom,
  upOnScreen,
  type Vec,
} from '../src/input/tiltSteer';

const RAD = Math.PI / 180;
/** Up as the screen sees it: leaned back from upright, and turned like a wheel (+ right). */
const held = (lean: number, wheel: number): Vec => {
  const y = Math.cos(lean * RAD);
  return [-y * Math.sin(wheel * RAD), y * Math.cos(wheel * RAD), Math.sin(lean * RAD)];
};

describe('tilt steering', () => {
  it('knows which way is up in both landscape directions', () => {
    const close = (v: Vec, w: Vec) => v.forEach((c, i) => expect(c).toBeCloseTo(w[i]!));
    close(upOnScreen(90, 0, 0), [0, 1, 0]);
    close(upOnScreen(0, 0, 90), [0, 0, 1]);
    // Upright in landscape: the left or the right long side of the phone points up.
    close(upOnScreen(0, -90, 90), [0, 1, 0]);
    close(upOnScreen(0, 90, 270), [0, 1, 0]);
  });

  it.each([0, 30, 60, 80])('works the same way when leaned back %i degrees', (lean) => {
    const rest = held(lean, 0);
    expect(tiltFrom(rest, held(lean, 15)).side).toBeGreaterThan(2);
    expect(tiltFrom(rest, held(lean, -15)).side).toBeLessThan(-2);
    expect(tiltFrom(rest, held(lean + 10, 0)).back).toBeCloseTo(-10);
    expect(tiltFrom(rest, held(lean - 10, 0)).back).toBeCloseTo(10);
    expect(tiltFrom(rest, held(lean - 10, 0)).side).toBeCloseTo(0);
  });

  it('works lying on one side', () => {
    const rest: Vec = [1, 0, 0];
    const turned = (deg: number): Vec => [Math.cos(deg * RAD), Math.sin(deg * RAD), 0];
    expect(tiltFrom(rest, turned(12)).side).toBeCloseTo(12);
    expect(tiltFrom(rest, turned(-12)).side).toBeCloseTo(-12);
  });

  it('turns gently at first and fully at a comfortable angle', () => {
    expect(turnFrom(1.5, 1)).toBe(0);
    expect(turnFrom(4, 1)).toBeGreaterThan(0.05);
    expect(turnFrom(4, 1)).toBeLessThan(0.25);
    expect(turnFrom(-40, 1)).toBe(-1);
    expect(turnFrom(6, 2)).toBeGreaterThan(turnFrom(6, 1));
  });

  it.each([1, -1])('a small tilt looks up or down a little and stops there (%i)', (sign) => {
    const ship = createShip();
    const input = createInputState();
    const climb = new Climb();
    const walls = new TriangleGrid([]);
    const hold = (tilt: number, seconds: number) => {
      input.climb = climbFrom(tilt * sign, 1);
      for (let t = 0; t < seconds; t += 1 / 120) {
        climb.step(ship, input, false, 1 / 120);
        stepShip(ship, input, { autoLevel: true, autoLevelStrength: 1.5 }, walls, 1 / 120);
      }
      return (Math.asin(localAxis(ship.orientation, 0, 0, 1).y) / RAD) * sign;
    };
    hold(0, 0.1);
    const soon = hold(5, 0.4);
    expect(soon).toBeGreaterThan(12);
    expect(soon).toBeLessThan(22);
    expect(Math.abs(hold(5, 20) - soon)).toBeLessThan(3);
    expect(hold(0, 0.5)).toBeCloseTo(0, -1);
    expect(hold(0, 5)).toBeCloseTo(0, 0);
    // Turning around does not change how high the view is, even when it is steep.
    const steep = hold(17, 3);
    expect(steep).toBeGreaterThan(70);
    input.yaw = 1;
    expect(Math.abs(hold(17, 2) - steep)).toBeLessThan(2);
    input.yaw = 0;
    hold(0, 5);
    // A drag moves the view; it finds back to the phone's angle.
    input.lookPitch = 0.5 * sign;
    expect(hold(0, 0.8)).toBeGreaterThan(20);
    expect(hold(0, 8)).toBeCloseTo(0, 0);
  });

  it('takes any grip as the centre, follows sinking hands but not a held turn', () => {
    const centre = new TiltCentre();
    let now = 0;
    const hold = (lean: number, wheel: number, seconds: number) => {
      let tilt = null;
      for (let i = 0; i < seconds * 60; i++)
        tilt = centre.measure(held(lean, wheel), (now += 1000 / 60));
      return tilt;
    };
    expect(hold(40, 5, 0.2)).toBeNull();
    expect(hold(40, 5, 1)!.side).toBeCloseTo(0);
    expect(hold(41, 5, 60)!.back).toBeCloseTo(0, 0);
    const before = hold(42, 20, 0.1)!.side;
    expect(hold(42, 20, 60)!.side).toBeCloseTo(before);
  });

  it('is on by default, also for settings saved by the previous version', () => {
    expect(DEFAULT_SETTINGS.touch.tilt).toBe('steer');
    expect(sanitizeSettings({ touch: { tilt: false } }).touch.tilt).toBe('steer');
    expect(sanitizeSettings({ touch: { tilt: 'off' } }).touch.tilt).toBe('off');
  });
});
