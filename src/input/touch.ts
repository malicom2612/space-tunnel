import { ICONS } from '../ui/icons';
import type { InputState } from './inputState';

const RADIANS_PER_PIXEL = 0.0055;
const STICK_RADIUS = 60;

export interface TouchLayout {
  /** Multiplier for control size. */
  size: number;
  opacity: number;
  /** Put the joystick on the right and the buttons on the left. */
  swap: boolean;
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
  private readonly looks = new Map<number, { x: number; y: number }>();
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
        const m = Math.hypot(x, y);
        if (m > 1) {
          x /= m;
          y /= m;
        }
        this.move = { x, y };
        this.knob.style.transform = `translate(${x * this.radius}px, ${y * this.radius}px)`;
      },
      up: (e) => {
        if (e.pointerId === this.stickPointer) this.releaseStick();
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
      down: (e: PointerEvent) => void this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY }),
      move: (e: PointerEvent) => {
        const last = this.looks.get(e.pointerId);
        if (!last) return;
        this.dx += e.clientX - last.x;
        this.dy += e.clientY - last.y;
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

  private releaseStick(): void {
    this.stickPointer = null;
    this.move = { x: 0, y: 0 };
    this.stick.classList.remove('active');
    this.stick.style.left = this.stick.style.top = '';
    this.knob.style.transform = '';
  }

  setLayout({ size, opacity, swap }: TouchLayout): void {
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
    this.looks.clear();
    this.dx = this.dy = 0;
    for (const [name, pointers] of this.held) {
      pointers.clear();
      this.root.querySelector(`.btn-${name}`)?.classList.remove('pressed');
    }
  }

  read(out: InputState): void {
    const on = (name: ButtonName) => (this.held.get(name)!.size > 0 ? 1 : 0);
    out.moveX = this.move.x;
    out.moveZ = this.move.y === 0 ? 0 : -this.move.y;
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
