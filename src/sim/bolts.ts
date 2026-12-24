import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { raycast, type Triangle } from './collision';
import { localAxis, type Ship } from './ship';
import { TUNING } from './tuning';

export interface Bolt {
  position: Vector3;
  velocity: Vector3;
  life: number;
}

/** Minimal weapon: enough to prove the fire button works on every input scheme. */
export class Bolts {
  readonly active: Bolt[] = [];
  private cooldown = 0;
  fired = 0;

  step(ship: Ship, fire: boolean, walls: readonly Triangle[], dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    for (let i = this.active.length - 1; i >= 0; i--) {
      const bolt = this.active[i]!;
      const travel = TUNING.boltSpeed * dt;
      const dir = bolt.velocity.normalizeToNew();
      bolt.life -= dt;
      if (bolt.life <= 0 || raycast(walls, bolt.position, dir, travel) !== null) {
        this.active.splice(i, 1);
      } else {
        bolt.position.addInPlace(dir.scale(travel));
      }
    }
    if (fire && this.cooldown === 0) {
      this.cooldown = TUNING.fireInterval;
      this.fired++;
      const forward = localAxis(ship.orientation, 0, 0, 1);
      this.active.push({
        position: ship.position.add(localAxis(ship.orientation, 0, -0.3, 0)),
        velocity: forward.scale(TUNING.boltSpeed),
        life: TUNING.boltLifetime,
      });
    }
  }
}
