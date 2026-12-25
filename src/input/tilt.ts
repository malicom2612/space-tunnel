import type { InputState } from './inputState';
import { CLIMB_MAX, climbFrom, TiltCentre, turnFrom, upOnScreen, type Vec } from './tiltSteer';

export interface TiltOptions {
  sensitivity: number;
  invertY: boolean;
  invertX: boolean;
}

export type TiltMode = 'steer' | 'aim' | 'off';

const RAD = Math.PI / 180;
/** Aim turn per phone turn at sensitivity 1. */
const GAIN = 1.8;
/** deg/s below which movement is only a trembling hand. */
const TREMBLE = 1.5;
/** A sensor that says nothing for this long is not there. */
const SENSOR_WAIT = 1500;

/**
 * Phone turn rates to aim rates (yaw right, nose up), in rad/s. `x` and `y` are rates in
 * deg/s around the phone's own short and long axis; `angle` is how far the screen is rotated.
 * The phone works like a window: turning it to the right looks to the right.
 */
export function tiltToLook(x: number, y: number, angle: number): { yaw: number; pitch: number } {
  const a = angle * RAD;
  const aroundRight = x * Math.cos(a) - y * Math.sin(a);
  const aroundUp = x * Math.sin(a) + y * Math.cos(a);
  const rate = Math.hypot(aroundRight, aroundUp);
  if (rate <= TREMBLE) return { yaw: 0, pitch: 0 };
  const k = ((rate - TREMBLE) / rate) * RAD;
  return { yaw: -aroundUp * k, pitch: aroundRight * k };
}

type SensorEvent = {
  /** iOS and recent Chrome. */
  requestPermission?: () => Promise<PermissionState>;
};

function screenAngle(): number {
  const old = (window as { orientation?: number }).orientation;
  return screen.orientation?.angle ?? old ?? 0;
}

/**
 * The phone as a controller. `steer`: hold it tilted to keep turning, like a wheel.
 * `aim`: every small turn of the phone moves the sight by as much, for fine aim.
 */
export class TiltInput {
  private mode: TiltMode = 'off';
  private works = false;
  private yaw = 0;
  private pitch = 0;
  private last = 0;
  private angle = 0;
  private readonly centre = new TiltCentre();
  /** Last known. Browsers send nothing new while the phone is held still. */
  private up: Vec | null = null;

  get steers(): boolean {
    return this.mode === 'steer';
  }

  /** Must be called straight from a tap: the browser may ask the player. */
  async ask(mode: Exclude<TiltMode, 'off'>): Promise<'ok' | 'denied' | 'closed' | 'missing'> {
    const name = mode === 'steer' ? 'DeviceOrientationEvent' : 'DeviceMotionEvent';
    const type = (window as unknown as Record<string, SensorEvent | undefined>)[name];
    if (!type) return 'missing';
    try {
      const answer = type.requestPermission ? await type.requestPermission() : 'granted';
      if (answer === 'granted') return 'ok';
      return answer === 'prompt' ? 'closed' : 'denied';
    } catch {
      return 'denied';
    }
  }

  /** Start listening after `ask`. False when no sensor answers. */
  async start(mode: Exclude<TiltMode, 'off'>): Promise<boolean> {
    if (this.mode !== mode) {
      this.stop();
      this.mode = mode;
      if (mode === 'steer') window.addEventListener('deviceorientation', this.onOrientation);
      else window.addEventListener('devicemotion', this.onMotion);
    }
    const until = performance.now() + SENSOR_WAIT;
    while (!this.works && this.mode === mode && performance.now() < until) {
      await new Promise((done) => setTimeout(done, 50));
    }
    // Stopped or switched meanwhile: whoever did that takes care of the rest.
    return this.works || this.mode !== mode;
  }

  stop(): void {
    window.removeEventListener('deviceorientation', this.onOrientation);
    window.removeEventListener('devicemotion', this.onMotion);
    this.mode = 'off';
    this.works = false;
    this.up = null;
    this.reset();
  }

  /** Drop everything measured; steering takes the next grip as its centre. */
  reset(): void {
    this.yaw = this.pitch = 0;
    this.centre.reset();
  }

  /** Where the phone is steering, -1..1, for the display. */
  readonly steering = { active: false, yaw: 0, pitch: 0 };

  private readonly onOrientation = (e: DeviceOrientationEvent) => {
    if (typeof e.beta !== 'number' || typeof e.gamma !== 'number') return;
    this.works = true;
    const angle = screenAngle();
    if (angle !== this.angle) this.centre.reset();
    this.angle = angle;
    this.up = upOnScreen(e.beta, e.gamma, angle);
  };

  private readonly onMotion = (e: DeviceMotionEvent) => {
    // Browsers report alpha, beta, gamma around x, y, z here, unlike in deviceorientation.
    const { alpha, beta } = e.rotationRate ?? {};
    if (typeof alpha !== 'number' || typeof beta !== 'number') return;
    this.works = true;
    const dt = Math.min(0.05, Math.max(0, (e.timeStamp - this.last) / 1000));
    this.last = e.timeStamp;
    const look = tiltToLook(alpha, beta, screenAngle());
    this.yaw += look.yaw * dt;
    this.pitch += look.pitch * dt;
  };

  read(out: InputState, o: TiltOptions): void {
    const x = o.invertX ? -1 : 1;
    const y = o.invertY ? -1 : 1;
    const { steering } = this;
    steering.active = false;
    steering.yaw = steering.pitch = 0;
    if (this.mode === 'steer') {
      const tilt = this.up && this.centre.measure(this.up, performance.now());
      if (!tilt) return;
      steering.active = true;
      out.yaw = turnFrom(tilt.side, o.sensitivity) * x;
      out.climb = climbFrom(tilt.back, o.sensitivity) * y;
      steering.yaw = out.yaw;
      steering.pitch = out.climb / CLIMB_MAX;
      return;
    }
    const gain = GAIN * o.sensitivity;
    out.lookYaw += this.yaw * gain * x;
    out.lookPitch += this.pitch * gain * y;
    this.yaw = this.pitch = 0;
  }
}
