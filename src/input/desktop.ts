import type { InputState } from './inputState';

const RADIANS_PER_PIXEL = 0.0022;

/** Keyboard + mouse (Pointer Lock). Uses physical key codes, so any keyboard language works. */
export class DesktopInput {
  private readonly keys = new Set<string>();
  private dx = 0;
  private dy = 0;
  private mouseFire = false;
  private mouseFire2 = false;
  private cycle = 0;
  private lastWheel = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'KeyR' && !e.repeat) this.cycle = 1;
      this.keys.add(e.code);
      // Stop Space / arrows from scrolling or re-clicking a focused button.
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 2 && this.locked) this.mouseFire2 = true;
      if (e.button !== 0) return;
      // The first click captures the mouse; later ones shoot.
      if (this.locked) this.mouseFire = true;
      else this.lock();
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        // One step per notch; trackpads send many tiny events, so wait between steps.
        if (!this.locked || Math.abs(e.deltaY) < 4 || e.timeStamp - this.lastWheel < 150) return;
        this.lastWheel = e.timeStamp;
        this.cycle = Math.sign(e.deltaY);
      },
      { passive: true },
    );
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseFire = false;
      if (e.button === 2) this.mouseFire2 = false;
    });
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  lock(): void {
    // Unsupported on touch-only browsers, and may reject if called too soon after Esc.
    Promise.resolve(this.canvas.requestPointerLock?.()).catch(() => {});
  }

  reset(): void {
    this.keys.clear();
    this.mouseFire = this.mouseFire2 = false;
    this.cycle = 0;
    this.dx = this.dy = 0;
  }

  read(out: InputState): void {
    const axis = (plus: string, minus: string) =>
      Number(this.keys.has(plus)) - Number(this.keys.has(minus));
    out.moveX = axis('KeyD', 'KeyA');
    out.moveY = axis('Space', 'KeyC');
    out.moveZ = axis('KeyW', 'KeyS');
    out.roll = axis('KeyE', 'KeyQ');
    out.yaw = axis('ArrowRight', 'ArrowLeft');
    out.pitch = axis('ArrowUp', 'ArrowDown');
    out.lookYaw += this.dx * RADIANS_PER_PIXEL;
    out.lookPitch -= this.dy * RADIANS_PER_PIXEL;
    this.dx = this.dy = 0;
    out.fire = this.mouseFire;
    out.fire2 = this.mouseFire2 || this.keys.has('KeyF');
    out.cycle += this.cycle;
    this.cycle = 0;
  }
}
