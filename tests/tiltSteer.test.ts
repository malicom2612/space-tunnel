import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/core/settings';
import { steerRate, TiltCentre, tiltFrom, upOnScreen, type Vec } from '../src/input/tiltSteer';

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

  it('rests near the centre, is gentle at first and full at a comfortable angle', () => {
    expect(steerRate(2, 3, 1)).toEqual({ yaw: 0, pitch: 0 });
    expect(steerRate(6, 0, 1).yaw).toBeLessThan(0.2);
    expect(steerRate(18, 0, 1).yaw).toBeCloseTo(1);
    expect(steerRate(-40, 0, 1).yaw).toBe(-1);
    expect(steerRate(8, 0, 2).yaw).toBeGreaterThan(steerRate(8, 0, 1).yaw);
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
    expect(hold(42, 5, 60)!.back).toBeCloseTo(0, 0);
    const before = hold(42, 20, 0.1)!.side;
    expect(hold(42, 20, 60)!.side).toBeCloseTo(before);
  });

  it('is on by default, also for settings saved by the previous version', () => {
    expect(DEFAULT_SETTINGS.touch.tilt).toBe('steer');
    expect(sanitizeSettings({ touch: { tilt: false } }).touch.tilt).toBe('steer');
    expect(sanitizeSettings({ touch: { tilt: 'off' } }).touch.tilt).toBe('off');
  });
});
