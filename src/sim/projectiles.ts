import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Rng } from '../core/rng';
import { raycastHit, type Walls } from './collision';
import { WEAPONS, type WeaponKind } from './config';
import type { GameEvent } from './events';
import { damage, type Target, type Team } from './health';
import { Pool } from './pool';

export interface Projectile {
  weapon: WeaponKind;
  team: Team;
  position: Vector3;
  velocity: Vector3;
  life: number;
  target: Target | null;
}

const MAX_PROJECTILES = 256;

/** Distance along the ray to a sphere, or Infinity. 0 when it starts inside. */
export function raySphere(o: Vector3, d: Vector3, center: Vector3, radius: number): number {
  const x = center.x - o.x;
  const y = center.y - o.y;
  const z = center.z - o.z;
  const along = x * d.x + y * d.y + z * d.z;
  const gap = x * x + y * y + z * z - radius * radius;
  if (gap <= 0) return 0;
  const under = along * along - gap;
  return along <= 0 || under < 0 ? Infinity : along - Math.sqrt(under);
}

/** Random direction within `angle` radians of `dir`. */
export function scatter(dir: Vector3, angle: number, rng: Rng): Vector3 {
  if (angle <= 0) return dir.clone();
  const side = Vector3.Cross(dir, Math.abs(dir.y) < 0.9 ? Vector3.Up() : Vector3.Right());
  side.normalize();
  const up = Vector3.Cross(side, dir);
  const r = Math.tan(angle) * Math.sqrt(rng());
  const a = rng() * Math.PI * 2;
  return dir
    .add(side.scale(Math.cos(a) * r))
    .addInPlace(up.scale(Math.sin(a) * r))
    .normalize();
}

/** Every shot in flight, from both teams. */
export class Projectiles {
  readonly pool = new Pool<Projectile>(MAX_PROJECTILES, () => ({
    weapon: 'laser',
    team: 'player',
    position: new Vector3(),
    velocity: new Vector3(),
    life: 0,
    target: null,
  }));
  /** For the accuracy score. */
  hits = 0;
  private readonly dir = new Vector3();

  constructor(
    private readonly walls: Walls,
    private readonly events: GameEvent[],
  ) {}

  /** `dir` must be a unit vector. */
  spawn(
    weapon: WeaponKind,
    team: Team,
    position: Vector3,
    dir: Vector3,
    target: Target | null = null,
  ): void {
    const p = this.pool.take();
    if (!p) return;
    p.weapon = weapon;
    p.team = team;
    p.position.copyFrom(position);
    dir.scaleToRef(WEAPONS[weapon].speed, p.velocity);
    p.life = WEAPONS[weapon].life;
    p.target = target;
  }

  step(targets: readonly Target[], dt: number): void {
    const { pool, dir } = this;
    for (let i = pool.count - 1; i >= 0; i--) {
      const p = pool.at(i);
      const w = WEAPONS[p.weapon];
      p.life -= dt;
      if (w.turnRate && p.target) this.home(p, w.turnRate * dt);
      p.velocity.scaleToRef(1 / w.speed, dir);
      const travel = w.speed * dt;
      let reach = travel;
      let struck: Target | null = null;
      for (const t of targets) {
        if (t.team === p.team || t.health <= 0) continue;
        const d = raySphere(p.position, dir, t.position, t.radius + w.radius);
        if (d < reach) {
          reach = d;
          struck = t;
        }
      }
      const wall = raycastHit(this.walls, p.position, dir, reach);
      if (wall) {
        reach = wall.distance;
        struck = null;
      }
      p.position.addInPlace(dir.scaleInPlace(reach));
      const boom = w.splash && (wall || struck || p.life <= 0);
      if (struck) this.strike(p, struck);
      else if (wall) {
        const { normal } = wall;
        const position = p.position.clone();
        this.events.push({ type: 'wallHit', weapon: p.weapon, position, normal });
      }
      if (boom) {
        // Step back from the wall, or it would shield everything.
        if (wall) p.position.addInPlace(wall.normal.scale(0.2));
        this.explode(p.position, w.splash!, w.damage, p.team, targets, struck);
      }
      if (struck || wall || p.life <= 0) {
        p.target = null;
        pool.remove(i);
      }
    }
  }

  private strike(p: Projectile, target: Target): void {
    const dealt = damage(target, WEAPONS[p.weapon].damage, p.position.subtract(p.velocity));
    const player = p.team === 'player';
    if (player) this.hits++;
    this.events.push({
      type: 'hit',
      position: p.position.clone(),
      player,
      armored: dealt === 0,
    });
  }

  /** Damage falls off to nothing at the edge, and walls protect. */
  explode(
    center: Vector3,
    radius: number,
    amount: number,
    team: Team,
    targets: readonly Target[],
    skip: Target | null = null,
  ): void {
    this.events.push({ type: 'explosion', position: center.clone(), size: radius });
    for (const t of targets) {
      if (t === skip || t.team === team || t.health <= 0) continue;
      const to = t.position.subtract(center);
      const length = to.length();
      const gap = Math.max(0, length - t.radius);
      if (gap >= radius) continue;
      if (length > 0.01 && raycastHit(this.walls, center, to.scaleInPlace(1 / length), gap)) {
        continue;
      }
      damage(t, amount * (1 - gap / radius), center);
    }
  }

  private home(p: Projectile, step: number): void {
    const target = p.target!;
    if (target.health <= 0) {
      p.target = null;
      return;
    }
    turnToward(p.velocity, target.position.subtract(p.position), step);
  }

  clear(team?: Team): void {
    for (let i = this.pool.count - 1; i >= 0; i--) {
      if (!team || this.pool.at(i).team === team) this.pool.remove(i);
    }
  }
}

/** Rotate `v` toward `wanted` by at most `step` radians, keeping its length. */
export function turnToward(v: Vector3, wanted: Vector3, step: number): void {
  const length = v.length();
  const goal = wanted.length();
  if (length < 1e-6 || goal < 1e-6) return;
  const a = v.scale(1 / length);
  const b = wanted.scale(1 / goal);
  const angle = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(a, b))));
  if (angle <= step) {
    v.copyFrom(b).scaleInPlace(length);
    return;
  }
  let side = b.subtract(a.scale(Vector3.Dot(a, b)));
  if (side.lengthSquared() < 1e-8) side = Vector3.Cross(a, Math.abs(a.y) < 0.9 ? UP : RIGHT);
  side.normalize();
  v.copyFrom(a.scaleInPlace(Math.cos(step)).addInPlace(side.scale(Math.sin(step))));
  v.normalize().scaleInPlace(length);
}

const UP = Vector3.Up();
const RIGHT = Vector3.Right();
