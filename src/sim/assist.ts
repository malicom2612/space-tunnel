import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { InputState } from '../input/inputState';
import { WEAPONS } from './config';
import type { Target } from './health';
import { localAxis, type Ship } from './ship';

export interface AssistOptions {
  autoFire: boolean;
  aimAssist: boolean;
  /** Help more: tilting a phone turns well but aims coarsely. */
  strong?: boolean;
}

const FIRE_RANGE = 45;
/** Radians around a target in which the sight slows down and is drawn in. */
const PULL_CONE = 0.24;
/** 1/s. */
const PULL = 1.8;
const MAX_PULL = 0.55;
/** Extra radians in which laser shots bend to the target. */
const BEND = 0.045;
/** How much more of all that with `strong`. */
const STRONG = { cone: 1.5, pull: 2, bend: 1.8 };
/** After the player looks away from a target, leave them alone for this long. */
const LET_GO = 0.35;
/** Automatic fire stops when dry and waits for a useful charge. */
const RESTART_ENERGY = 25;

/** Where to aim so a laser bolt meets the target. */
export function laserLead(from: Vector3, target: Target): Vector3 {
  const time = Vector3.Distance(from, target.position) / WEAPONS.laser.speed;
  return target.position.add(target.velocity.scale(time));
}

/** Takes over what a thumb cannot do: firing, and the last bit of aiming. */
export class Assist {
  private letGo = 0;
  private recharging = false;
  /** Laser shots go here instead of straight ahead. */
  aim: Vector3 | null = null;
  fire = false;

  /** Adjusts the look input and decides about fire. `lock` is a visible enemy near the sight. */
  step(
    ship: Ship,
    input: InputState,
    lock: Target | null,
    energy: number,
    { autoFire, aimAssist, strong }: AssistOptions,
    dt: number,
  ): void {
    this.aim = null;
    this.fire = false;
    this.letGo = Math.max(0, this.letGo - dt);
    if (energy < WEAPONS.laser.energy! * 1.5) this.recharging = true;
    else if (energy >= RESTART_ENERGY) this.recharging = false;
    if (!lock || lock.health <= 0) return;

    const lead = laserLead(ship.position, lock);
    const to = lead.subtract(ship.position);
    const distance = to.length();
    const z = Vector3.Dot(to, localAxis(ship.orientation, 0, 0, 1));
    if (z <= 0 || distance < 1e-3) return;
    const yaw = Math.atan2(Vector3.Dot(to, localAxis(ship.orientation, 1, 0, 0)), z);
    const pitch = Math.atan2(Vector3.Dot(to, localAxis(ship.orientation, 0, 1, 0)), z);
    const off = Math.hypot(yaw, pitch);
    const size = Math.atan(lock.radius / distance);

    const more = strong ? STRONG : { cone: 1, pull: 1, bend: 1 };
    const cone = PULL_CONE * more.cone + size;
    if (off < size + (aimAssist ? BEND * more.bend : 0)) {
      if (aimAssist) this.aim = lead;
      this.fire = autoFire && !this.recharging && distance < FIRE_RANGE;
    }
    if (!aimAssist || off > cone) return;
    // A phone is never held perfectly level, so only a clear tilt counts as looking away.
    const tilting = Math.hypot(input.yaw, input.pitch) > 0.3;
    const x = input.lookYaw + (tilting ? input.yaw * dt : 0);
    const y = input.lookPitch + (tilting ? input.pitch * dt : 0);
    if (x * yaw + y * pitch < 0 && off > size) this.letGo = LET_GO;
    const near = 1 - off / cone;
    if (this.letGo === 0) {
      input.lookYaw *= 1 - 0.45 * near;
      input.lookPitch *= 1 - 0.45 * near;
      input.yaw *= 1 - 0.45 * near;
      input.pitch *= 1 - 0.45 * near;
      const pull = Math.min(PULL, MAX_PULL / Math.max(off, 1e-3)) * more.pull * dt;
      input.lookYaw += yaw * pull;
      input.lookPitch += pitch * pull;
    }
  }
}
