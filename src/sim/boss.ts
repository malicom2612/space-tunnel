import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Rng } from '../core/rng';
import { at, type Room } from '../world/path';
import { moveSphere, type Walls } from './collision';
import { BOSS, PLAYER, type AttackKind, type WeakPointId } from './config';
import type { GameEvent } from './events';
import { damage, type Target } from './health';
import { lookRotation } from './orient';
import { scatter, turnToward, type Projectiles } from './projectiles';
import { localAxis } from './ship';

export interface BossWorld {
  walls: Walls;
  player: Target;
  projectiles: Projectiles;
  events: GameEvent[];
  rng: Rng;
  easy: boolean;
  /** Launch a helper drone, if there are not too many already. */
  spawnDrone: (position: Vector3) => void;
}

/** A spot on the boss that takes damage while its phase runs. */
export class WeakPoint implements Target {
  readonly team = 'enemy';
  readonly position = new Vector3();
  readonly velocity: Vector3;
  readonly radius: number;
  readonly maxHealth: number;
  readonly offset: Vector3;
  health: number;
  armored = true;
  weakness = 1;
  sinceHit = Infinity;

  constructor(
    readonly id: WeakPointId,
    velocity: Vector3,
  ) {
    const c = BOSS.weakPoints[id];
    this.offset = new Vector3(...(c.offset as [number, number, number]));
    this.radius = c.radius;
    this.health = this.maxHealth = c.health;
    this.velocity = velocity;
  }

  get lockable(): boolean {
    return !this.armored;
  }

  onDamage(): void {}
}

export type BossState = 'asleep' | 'fight' | 'stagger' | 'dead';

const STAGGER = 2.6;

/** Large robot. Its body only stops shots; each phase opens other weak points. */
export class Boss implements Target {
  readonly team = 'enemy';
  readonly radius = BOSS.radius;
  readonly maxHealth = 1;
  readonly lockable = false;
  readonly velocity = Vector3.Zero();
  readonly position: Vector3;
  readonly facing: Vector3;
  readonly weakPoints: WeakPoint[];
  orientation: Quaternion;
  health = 1;
  armored = true;
  sinceHit = Infinity;
  state: BossState = 'asleep';
  phase = 0;
  attack: AttackKind | null = null;
  /** 0..1 warning before a charge or a nova. */
  charge = 0;
  time = 0;
  private stateTime = 0;
  private attackTime = 0;
  private shot = 0;
  private wait = 2;
  private next = 0;
  private touchWait = 0;
  private readonly chargeDir = new Vector3();
  private readonly center: Vector3;

  constructor(private readonly room: Room) {
    this.center = at(room.ring, 0, 0, room.length / 2);
    this.position = at(room.ring, 0, 0, room.length * 0.62);
    this.facing = room.ring.forward.scale(-1);
    this.orientation = lookRotation(this.facing);
    this.weakPoints = (Object.keys(BOSS.weakPoints) as WeakPointId[]).map(
      (id) => new WeakPoint(id, this.velocity),
    );
    this.place();
  }

  onDamage(): void {}

  get alive(): boolean {
    return this.state === 'fight' || this.state === 'stagger';
  }

  /** Health left in the current phase, 0..1. */
  get phaseHealth(): number {
    const weak = this.weak(this.phase);
    const sum = (k: 'health' | 'maxHealth') => weak.reduce((t, w) => t + w[k], 0);
    return sum('health') / sum('maxHealth');
  }

  private weak(phase: number): WeakPoint[] {
    const ids: string[] = BOSS.phases[phase]!.weak;
    return this.weakPoints.filter((w) => ids.includes(w.id));
  }

  start(events: GameEvent[]): void {
    this.state = 'fight';
    this.stateTime = 0;
    this.open(events);
  }

  private open(events: GameEvent[]): void {
    for (const w of this.weak(this.phase)) w.armored = false;
    this.attack = null;
    this.next = 0;
    this.wait = 1.8;
    events.push({ type: 'bossPhase', hint: BOSS.phases[this.phase]!.hint });
  }

  /** After the player's death: the current phase starts over, earlier ones stay done. */
  reset(): void {
    if (!this.alive) return;
    this.state = 'asleep';
    this.position.copyFrom(at(this.room.ring, 0, 0, this.room.length * 0.62));
    this.velocity.setAll(0);
    this.facing.copyFrom(this.room.ring.forward).scaleInPlace(-1);
    this.attack = null;
    this.charge = 0;
    for (const w of this.weak(this.phase)) {
      w.health = w.maxHealth;
      w.armored = true;
    }
    this.place();
  }

  private place(): void {
    this.orientation = lookRotation(this.facing);
    for (const w of this.weakPoints) {
      w.offset.applyRotationQuaternionToRef(this.orientation, w.position);
      w.position.addInPlace(this.position);
    }
  }

  step(world: BossWorld, dt: number): void {
    this.time += dt;
    this.stateTime += dt;
    this.sinceHit += dt;
    for (const w of this.weakPoints) {
      w.sinceHit += dt;
      w.weakness = world.easy ? PLAYER.easy.bossWeakness : 1;
    }
    if (!this.alive) return;
    if (this.state === 'stagger') this.stagger(world, dt);
    else this.fight(world, dt);
    this.place();
    this.touch(world, dt);
  }

  private stagger(world: BossWorld, dt: number): void {
    // Shudder, with explosions all over the hull.
    this.velocity.scaleInPlace(Math.exp(-4 * dt));
    if (Math.floor(this.stateTime / 0.3) !== Math.floor((this.stateTime - dt) / 0.3)) {
      const { rng } = world;
      const off = new Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
      const position = this.position.add(off.scaleInPlace(this.radius));
      world.events.push({ type: 'explosion', position, size: 2.5 });
    }
    if (this.stateTime < STAGGER) return;
    this.stateTime = 0;
    if (this.phase + 1 >= BOSS.phases.length) {
      this.state = 'dead';
      this.health = 0;
      world.events.push({ type: 'explosion', position: this.position.clone(), size: 14 });
      return;
    }
    this.phase++;
    this.state = 'fight';
    this.open(world.events);
  }

  private fight(world: BossWorld, dt: number): void {
    const phase = BOSS.phases[this.phase]!;
    const { player } = world;
    if (this.weak(this.phase).every((w) => w.health <= 0)) {
      for (const w of this.weakPoints) w.armored = true;
      this.state = 'stagger';
      this.stateTime = 0;
      this.attack = null;
      this.charge = 0;
      world.projectiles.clear('enemy');
      return;
    }
    const to = player.position.subtract(this.position);
    if (this.attack !== 'charge') {
      turnToward(this.facing, new Vector3(to.x, to.y * 0.5, to.z), phase.turnRate * dt);
      // Drift around the middle of the room.
      const t = this.time * 0.35;
      const goal = this.center.add(
        new Vector3(Math.sin(t) * 7, Math.sin(t * 1.7) * 4, Math.cos(t) * 7),
      );
      const wish = goal.subtractInPlace(this.position);
      const d = wish.length();
      if (d > 0.1) wish.scaleInPlace(Math.min(phase.speed, d) / d);
      this.velocity.addInPlace(wish.subtractInPlace(this.velocity).scaleInPlace(1.5 * dt));
    }
    moveSphere(world.walls, this.position, this.velocity, this.radius, dt);

    if (this.attack) {
      this.attackTime += dt;
      if (this.run(this.attack, world, dt)) {
        this.attack = null;
        this.charge = 0;
        this.wait = phase.pause * (world.easy ? PLAYER.easy.bossPause : 1);
      }
      return;
    }
    this.wait -= dt;
    if (this.wait > 0 || player.health <= 0) return;
    this.attack = phase.attacks[this.next++ % phase.attacks.length]!;
    this.attackTime = 0;
    this.shot = 0;
    if (this.attack === 'charge' || this.attack === 'nova') {
      world.events.push({ type: 'windup', position: this.position.clone() });
    }
  }

  /** One step of an attack. Returns true when it is over. */
  private run(attack: AttackKind, world: BossWorld, dt: number): boolean {
    const { player, projectiles, events, rng } = world;
    const t = this.attackTime;
    const fire = (
      weapon: 'bossShot' | 'bossMissile' | 'bossNova',
      x: number,
      y: number,
      d: Vector3,
    ) => {
      const from = this.position.add(localAxis(this.orientation, x, y, 3.4));
      projectiles.spawn(weapon, 'enemy', from, d, weapon === 'bossMissile' ? player : null);
      if (weapon !== 'bossNova')
        events.push({ type: 'fire', weapon, position: from, player: false });
    };
    /** Calls `fn` for each shot due by now. */
    const every = (gap: number, count: number, fn: (i: number) => void) => {
      while (this.shot < count && t >= this.shot * gap) fn(this.shot++);
      return this.shot >= count;
    };
    switch (attack) {
      case 'volley':
        // Three aimed salvos, from both arms in turn.
        return every(0.6, 3, (i) => {
          const x = i % 2 ? 3 : -3;
          const from = this.position.add(localAxis(this.orientation, x, -1, 3.4));
          const aim = player.position.add(player.velocity.scale(0.3)).subtractInPlace(from);
          aim.normalize();
          for (let k = 0; k < 4; k++) fire('bossShot', x, -1, scatter(aim, k ? 0.12 : 0, rng));
        });
      case 'sweep':
        // A moving fence of shots: fly over, under or through the gap in time.
        return every(0.07, 26, (i) => {
          const a = (i / 25 - 0.5) * 1.7 * (this.next % 2 ? 1 : -1);
          const flat = player.position.subtract(this.position).normalize();
          const side = Vector3.Cross(Vector3.Up(), flat).normalize();
          const d = flat.scale(Math.cos(a)).addInPlace(side.scale(Math.sin(a)));
          fire('bossShot', 0, 0, d.normalize());
        });
      case 'missiles':
        return every(0.35, 4, (i) => {
          const side = i % 2 ? 1 : -1;
          fire(
            'bossMissile',
            side * 2.4,
            2.4,
            localAxis(this.orientation, side * 0.7, 0.7, 0.4).normalize(),
          );
        });
      case 'drones':
        return every(0.6, 2, (i) => {
          world.spawnDrone(this.position.add(localAxis(this.orientation, i ? 5.4 : -5.4, 0, 0)));
        });
      case 'nova':
        this.charge = Math.min(1, t / 0.9);
        if (t < 0.9) return false;
        // Two shells of shots in all directions; the second fills the gaps of the first.
        return every(1, 2, (i) => {
          const n = 34;
          for (let k = 0; k < n; k++) {
            const y = 1 - (2 * (k + 0.5)) / n;
            const r = Math.sqrt(1 - y * y);
            const a = k * 2.39996 + i * 1.2;
            const d = new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
            projectiles.spawn('bossNova', 'enemy', this.position.add(d.scale(3.4)), d);
          }
          const position = this.position.clone();
          events.push({ type: 'fire', weapon: 'bossNova', position, player: false });
        });
      case 'charge': {
        const windup = 1.1;
        this.charge = Math.min(1, t / windup);
        if (t < windup) {
          this.velocity.scaleInPlace(Math.exp(-3 * dt));
          player.position.subtractToRef(this.position, this.chargeDir);
          this.chargeDir.normalize();
          turnToward(this.facing, this.chargeDir, 2.5 * dt);
          return false;
        }
        this.velocity.copyFrom(this.chargeDir).scaleInPlace(24);
        return t > windup + 1.1;
      }
    }
  }

  /** The hull pushes the player away, and hurts when it moves fast. */
  private touch({ player, events }: BossWorld, dt: number): void {
    this.touchWait = Math.max(0, this.touchWait - dt);
    const gap = player.position.subtract(this.position);
    const d = gap.length();
    const reach = this.radius + player.radius;
    if (d >= reach || d < 1e-3) return;
    gap.scaleInPlace(1 / d);
    const into = Vector3.Dot(player.velocity.subtract(this.velocity), gap);
    // Only the velocity: walls still have the last word on the position.
    if (into < 4) player.velocity.addInPlace(gap.scale(4 - into));
    if (this.touchWait > 0) return;
    this.touchWait = 0.8;
    damage(player, this.attack === 'charge' ? 26 : 8, this.position);
    const position = player.position.subtract(gap);
    events.push({ type: 'hit', position, player: false, armored: false });
  }
}
