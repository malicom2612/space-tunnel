import type { InputState } from './inputState';

export interface TiltOptions {
  sensitivity: number;
  invertY: boolean;
  invertX: boolean;
}

export type TiltStatus = 'on' | 'denied' | 'missing';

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

type MotionEventType = typeof DeviceMotionEvent & {
  /** iOS only. */
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

/** Fine aim by turning the phone. Measures movement, not position, so any grip works. */
export class TiltInput {
  private yaw = 0;
  private pitch = 0;
  private last = 0;
  private listening = false;
  private works = false;

  /** Must be called from a tap: iOS asks the player for permission. */
  async enable(): Promise<TiltStatus> {
    const type = (window as { DeviceMotionEvent?: MotionEventType }).DeviceMotionEvent;
    if (!type) return 'missing';
    if (this.works && this.listening) return 'on';
    try {
      if (type.requestPermission && (await type.requestPermission()) !== 'granted') return 'denied';
    } catch {
      return 'denied';
    }
    if (!this.listening) {
      this.listening = true;
      window.addEventListener('devicemotion', this.onMotion);
    }
    const until = performance.now() + SENSOR_WAIT;
    while (!this.works && performance.now() < until) {
      await new Promise((done) => setTimeout(done, 50));
    }
    if (this.works) return 'on';
    this.disable();
    return 'missing';
  }

  disable(): void {
    if (this.listening) window.removeEventListener('devicemotion', this.onMotion);
    this.listening = this.works = false;
    this.reset();
  }

  reset(): void {
    this.yaw = this.pitch = 0;
  }

  private readonly onMotion = (e: DeviceMotionEvent) => {
    // Browsers report alpha, beta, gamma around x, y, z here, unlike in deviceorientation.
    const { alpha, beta } = e.rotationRate ?? {};
    if (typeof alpha !== 'number' || typeof beta !== 'number') return;
    this.works = true;
    const dt = Math.min(0.05, Math.max(0, (e.timeStamp - this.last) / 1000));
    this.last = e.timeStamp;
    const old = (window as { orientation?: number }).orientation;
    const look = tiltToLook(alpha, beta, screen.orientation?.angle ?? old ?? 0);
    this.yaw += look.yaw * dt;
    this.pitch += look.pitch * dt;
  };

  read(out: InputState, o: TiltOptions): void {
    const gain = GAIN * o.sensitivity;
    out.lookYaw += this.yaw * gain * (o.invertX ? -1 : 1);
    out.lookPitch += this.pitch * gain * (o.invertY ? -1 : 1);
    this.reset();
  }
}
