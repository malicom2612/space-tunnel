import { ICONS } from '../ui/icons';
import type { InputState } from './inputState';
import { lookGain, stickResponse, wantsLock } from './touchFeel';

const RADIANS_PER_PIXEL = 0.0055;
const STICK_RADIUS = 60;

export interface TouchLayout {
  /** Multiplier for control size. */
  size: number;
  opacity: number;
  /** Put the joystick on the right and the buttons on the left. */
  swap: boolean;
  /** Hide everything that a second thumb has no time for. */
  simple: boolean;
  autoFire: boolean;
}

type ButtonName = 'up' | 'down' | 'rollLeft' | 'rollRight' | 'fire' | 'fire2';

const LABELS: Record<ButtonName, string> = {
  up: `${ICONS.up}<small>UP</small>`,
  down: `${ICONS.down}<small>DOWN</small>`,
  rollLeft: `${ICONS.rollLeft}<small>ROLL</small>`,
  rollRight: `${ICONS.rollRight}<small>ROLL</small>`,
  fire: `${ICONS.fire}<small>FIRE</small>`,
  fire2: `${ICONS.homing}<small>AMMO</small>`,
};

/**
 * On-screen joystick, look area and buttons. Every pointer is tracked by id, so
 * all of them work at the same time.
 */
export class TouchInput {
  private readonly root = document.createElement('div');
  private readonly stick = document.createElement('div');
  private readonly knob = document.createElement('div');
  private stickPointer: number | null = null;
  private origin = { x: 0, y: 0 };
  private move = { x: 0, y: 0 };
  private simple = true;
  /** Flying forward with the thumb off the stick. */
  private locked = false;
  private lockReady = false;
  private readonly looks = new Map<number, { x: number; y: number; t: number }>();
  private readonly held = new Map<ButtonName, Set<number>>();
  private dx = 0;
  private dy = 0;
  private radius = STICK_RADIUS;

  constructor(parent: HTMLElement) {
    this.root.className = 'touch';
    this.root.hidden = true;
    const moveZone = this.zone('zone zone-move');
    const lookZone = this.zone('zone zone-look');
    this.stick.className = 'stick';
    this.knob.className = 'knob';
    this.stick.appendChild(this.knob);
    this.root.appendChild(this.stick);

    this.track(moveZone, {
      down: (e) => {
        if (this.stickPointer !== null) return;
        this.setLocked(false);
        this.stickPointer = e.pointerId;
        this.origin = { x: e.clientX, y: e.clientY };
        this.stick.classList.add('active');
        this.stick.style.left = `${e.clientX}px`;
        this.stick.style.top = `${e.clientY}px`;
      },
      move: (e) => {
        if (e.pointerId !== this.stickPointer) return;
        let x = (e.clientX - this.origin.x) / this.radius;
        let y = (e.clientY - this.origin.y) / this.radius;
        this.lockReady = this.simple && wantsLock(x, y);
        this.stick.classList.toggle('ready', this.lockReady);
        const m = Math.hypot(x, y);
        if (m > 1) {
          x /= m;
          y /= m;
        }
        this.move = { x, y };
        this.knob.style.transform = `translate(${x * this.radius}px, ${y * this.radius}px)`;
      },
      up: (e) => {
        if (e.pointerId !== this.stickPointer) return;
        // A cancelled touch (a phone call, a system gesture) must not leave the ship flying.
        const lock = this.lockReady && e.type === 'pointerup';
        this.releaseStick();
        this.setLocked(lock);
      },
    });

    this.track(lookZone, this.lookHandlers());

    for (const name of Object.keys(LABELS) as ButtonName[]) {
      const button = document.createElement('div');
      button.className = `btn btn-${name}`;
      button.innerHTML = LABELS[name];
      const pointers = new Set<number>();
      this.held.set(name, pointers);
      // Dragging on a fire button also aims, so one thumb can do both.
      const look = name === 'fire' || name === 'fire2' ? this.lookHandlers() : null;
      this.track(button, {
        down: (e) => {
          pointers.add(e.pointerId);
          button.classList.add('pressed');
          look?.down(e);
        },
        move: (e) => look?.move(e),
        up: (e) => {
          pointers.delete(e.pointerId);
          button.classList.toggle('pressed', pointers.size > 0);
          look?.up(e);
        },
      });
      this.root.appendChild(button);
    }
    parent.appendChild(this.root);
  }

  private zone(className: string): HTMLElement {
    const el = document.createElement('div');
    el.className = className;
    this.root.appendChild(el);
    return el;
  }

  private lookHandlers() {
    return {
      down: (e: PointerEvent) =>
        void this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp }),
      move: (e: PointerEvent) => {
        const last = this.looks.get(e.pointerId);
        if (!last) return;
        const dx = e.clientX - last.x;
        const dy = e.clientY - last.y;
        const speed = Math.hypot(dx, dy) / Math.max(4, e.timeStamp - last.t);
        const gain = this.simple ? lookGain(speed) : 1;
        this.dx += dx * gain;
        this.dy += dy * gain;
        last.t = e.timeStamp;
        last.x = e.clientX;
        last.y = e.clientY;
      },
      up: (e: PointerEvent) => void this.looks.delete(e.pointerId),
    };
  }

  private track(
    el: HTMLElement,
    handlers: Record<'down' | 'move' | 'up', (e: PointerEvent) => void>,
  ): void {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // The pointer may already be gone; the zone still gets events while over it.
      }
      handlers.down(e);
    });
    el.addEventListener('pointermove', (e) => handlers.move(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      el.addEventListener(type, (e) => handlers.up(e));
    }
  }

  private setLocked(locked: boolean): void {
    this.locked = locked;
    this.stick.classList.toggle('locked', locked);
  }

  private releaseStick(): void {
    this.lockReady = false;
    this.stick.classList.remove('ready');
    this.stickPointer = null;
    this.move = { x: 0, y: 0 };
    this.stick.classList.remove('active');
    this.stick.style.left = this.stick.style.top = '';
    this.knob.style.transform = '';
  }

  setLayout({ size, opacity, swap, simple, autoFire }: TouchLayout): void {
    this.simple = simple;
    if (!simple) this.setLocked(false);
    this.root.classList.toggle('simple', simple);
    this.root.classList.toggle('auto-fire', simple && autoFire);
    this.radius = STICK_RADIUS * size;
    this.root.style.setProperty('--size', String(size));
    this.root.style.setProperty('--opacity', String(opacity));
    this.root.classList.toggle('swap', swap);
  }

  /** Icon of the selected weapon on the secondary fire button. */
  setSecondary(icon: string): void {
    this.root.querySelector('.btn-fire2')!.innerHTML = `${icon}<small>AMMO</small>`;
  }

  setVisible(visible: boolean): void {
    if (this.root.hidden === !visible) return;
    this.root.hidden = !visible;
    this.reset();
  }

  reset(): void {
    this.releaseStick();
    this.setLocked(false);
    this.looks.clear();
    this.dx = this.dy = 0;
    for (const [name, pointers] of this.held) {
      pointers.clear();
      this.root.querySelector(`.btn-${name}`)?.classList.remove('pressed');
    }
  }

  read(out: InputState): void {
    const on = (name: ButtonName) => (this.held.get(name)!.size > 0 ? 1 : 0);
    const { x, y } = this.simple ? stickResponse(this.move.x, this.move.y) : this.move;
    out.moveX = x;
    out.moveZ = this.locked ? 1 : y === 0 ? 0 : -y;
    out.moveY = on('up') - on('down');
    out.roll = on('rollRight') - on('rollLeft');
    out.yaw = out.pitch = 0;
    out.lookYaw += this.dx * RADIANS_PER_PIXEL;
    out.lookPitch -= this.dy * RADIANS_PER_PIXEL;
    this.dx = this.dy = 0;
    out.fire = on('fire') === 1;
    out.fire2 = on('fire2') === 1;
  }
}
