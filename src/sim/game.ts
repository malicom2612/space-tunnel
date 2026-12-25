import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { mulberry32, type Rng } from '../core/rng';
import type { InputState } from '../input/inputState';
import { at, type Ring } from '../world/path';
import type { Level, PickupSpawn } from '../world/station';
import { Assist, type AssistOptions } from './assist';
import { Boss } from './boss';
import { raycast } from './collision';
import { PLAYER, type PickupKind } from './config';
import { Doors } from './doors';
import { Enemy, type EnemyWorld } from './enemy';
import type { GameEvent } from './events';
import type { Target } from './health';
import { lookRotation } from './orient';
import { Player } from './player';
import { Climb } from './climb';
import { Projectiles } from './projectiles';
import { createShip, localAxis, stepShip, type FlightOptions, type Ship } from './ship';

import type { Training } from './training';

export type Stage =
  'training' | 'redKey' | 'redDoor' | 'blueKey' | 'blueDoor' | 'core' | 'boss' | 'escape' | 'done';

const OBJECTIVES: Record<Stage, string> = {
  training: '',
  redKey: 'Find the red key',
  redDoor: 'Open the red door',
  blueKey: 'Find the blue key',
  blueDoor: 'Open the blue door',
  core: 'Reach the core chamber',
  boss: 'Destroy the Core Warden',
  escape: 'Escape before the core blows',
  done: '',
};

export interface GameOptions extends FlightOptions {
  /** Touch helpers; off when missing. */
  assist?: AssistOptions;
  easy?: boolean;
}

export interface Pickup {
  kind: PickupKind;
  position: Vector3;
  /** Seconds until it comes back; 0 = there now. */
  away: number;
  /** Fixed items in the arena return, so the fight can always go on. */
  returns: boolean;
}

/** Enemies farther than this do not think, unless they are already hunting. */
const ACTIVE_DISTANCE = 75;
const PICKUP_REACH = 1.9;
const PICKUP_RETURN = 30;
const RESPAWN_DELAY = 2.2;
const LOCK_RANGE = 55;
const LOCK_COS = Math.cos(0.3);

export class Game {
  readonly events: GameEvent[] = [];
  readonly ship: Ship;
  readonly projectiles: Projectiles;
  readonly player: Player;
  readonly doors: Doors;
  readonly boss: Boss;
  enemies: Enemy[];
  pickups: Pickup[];
  stage: Stage = 'redKey';
  /** Seconds left to escape. */
  countdown = PLAYER.escapeSeconds;
  /** Play time in seconds. */
  time = 0;
  kills = 0;
  deaths = 0;
  /** What homing missiles would follow right now. */
  lock: Target | null = null;
  /** 0..1: how much of a fight is going on, for the music. */
  danger = 0;
  private readonly assist = new Assist();
  private readonly climb = new Climb();
  private readonly rng: Rng;
  private readonly world: EnemyWorld;
  private readonly targets: Target[] = [];
  private checkpoint: Ring;
  private deadFor = 0;
  private lockIn = 0;

  constructor(
    readonly level: Level,
    seed = 1,
    /** Practice in the empty core chamber instead of the mission. */
    readonly training: Training | null = null,
  ) {
    this.rng = mulberry32(seed);
    this.checkpoint = level.start;
    this.ship = createShip(level.start.center);
    this.ship.orientation.copyFrom(lookRotation(level.start.forward));
    this.projectiles = new Projectiles(level.walls, this.events);
    this.player = new Player(this.ship, this.projectiles, this.events, this.rng);
    this.doors = new Doors(level);
    this.boss = new Boss(level.arena);
    this.enemies = level.enemies.map((e) => new Enemy(e, this.rng));
    this.pickups = level.pickups.map((p) => this.pickup(p));
    this.world = {
      walls: level.walls,
      nav: level.nav,
      passable: this.doors.passable,
      player: this.player,
      enemies: this.enemies,
      projectiles: this.projectiles,
      events: this.events,
      rng: this.rng,
      easy: false,
    };
    if (training) {
      this.stage = 'training';
      this.boss.state = 'dead';
      this.enemies.length = this.pickups.length = 0;
      this.checkpoint = level.arena.ring;
      this.ship.position.copyFrom(training.start);
      this.ship.orientation.copyFrom(lookRotation(level.arena.ring.forward));
    }
  }

  private pickup({ kind, position }: PickupSpawn): Pickup {
    return { kind, position, away: 0, returns: this.inArena(position) };
  }

  /** Where the arena starts and ends along its own axis. */
  private inArena(p: Vector3): boolean {
    const { ring, length } = this.level.arena;
    const d = p.subtract(ring.center);
    const z = Vector3.Dot(d, ring.forward);
    return z > 1 && z < length && Math.abs(Vector3.Dot(d, ring.right)) < ring.halfW;
  }

  get objective(): string {
    return OBJECTIVES[this.stage];
  }

  /** Where the current objective is. */
  get goal(): Vector3 {
    const { level, boss, doors } = this;
    const key = (kind: PickupKind) =>
      this.pickups.find((p) => p.kind === kind)?.position ?? level.start.center;
    switch (this.stage) {
      case 'training':
        return this.training!.goal ?? this.ship.position;
      case 'redKey':
        return key('keyRed');
      case 'blueKey':
        return key('keyBlue');
      case 'redDoor':
        return doors.get('red').position;
      case 'blueDoor':
        return doors.get('blue').position;
      case 'core':
        return at(level.arena.ring, 0, 0, 5);
      case 'boss':
        return boss.position;
      default:
        return level.exit.center;
    }
  }

  /** Waypoints from the ship to the goal, ignoring locked doors. */
  route(): Vector3[] {
    if (this.training) return [this.goal];
    const { nav } = this.level;
    const { goal } = this;
    const from = nav.nearest(this.ship.position);
    const points = nav.route(from, nav.nearest(goal)).map((id) => nav.nodes[id]!.position);
    // The nearest waypoint may lie behind the ship.
    const [a, b] = points;
    if (a && b && Vector3.Distance(this.ship.position, b) < Vector3.Distance(a, b) + 1) {
      points.shift();
    }
    points.push(goal);
    return points;
  }

  step(input: InputState, options: GameOptions, dt: number): void {
    if (this.stage === 'done') return;
    const { ship, player, level, events } = this;
    this.time += dt;
    this.world.easy = !!options.easy;
    if (this.deadFor > 0) {
      this.deadFor += dt;
      ship.velocity.scaleInPlace(Math.exp(-2 * dt));
      if (this.deadFor > RESPAWN_DELAY) this.respawn();
    } else {
      const { assist } = options;
      // The turn rate lasts until the next read of the controls; slow it for this step only.
      const { yaw, pitch } = input;
      this.climb.step(ship, input, !!assist?.aimAssist && !!this.lock, dt);
      if (assist) this.assist.step(ship, input, this.lock, player.energy, assist, dt);
      stepShip(ship, input, options, level.walls, dt);
      input.yaw = yaw;
      input.pitch = pitch;
      this.updateLock(dt);
      if (player.step(input, this.lock, dt, assist && this.assist)) {
        for (const e of this.enemies) e.hear(ship.position, this.world);
      }
      this.collect(dt);
    }
    if (this.training) this.training.step(ship, player, this.enemies, events, dt);
    else this.doors.step(ship.position, player.keys, events, dt);

    let hunting = 0;
    // Training drones only do what the lesson makes them do.
    for (const e of this.training ? [] : this.enemies) {
      const near = Vector3.Distance(e.position, ship.position) < ACTIVE_DISTANCE;
      if (near || e.state !== 'patrol') e.step(this.world, dt);
      if (e.state === 'attack') hunting += e.kind === 'turret' ? 0.35 : 0.5;
      else if (e.state === 'search') hunting += 0.15;
    }
    this.bump();
    if (this.boss.alive) hunting = 1;
    this.danger += (Math.min(1, hunting) - this.danger) * (1 - Math.exp(-dt * 0.9));

    this.boss.step(
      {
        ...this.world,
        spawnDrone: (position) => {
          if (this.enemies.length < 2) this.addChaser(position);
        },
      },
      dt,
    );
    this.targets.length = 0;
    this.targets.push(player, ...this.enemies);
    if (this.stage === 'boss' && this.boss.state !== 'dead') {
      this.targets.push(...this.boss.weakPoints, this.boss);
    }
    this.projectiles.step(this.targets, dt);
    this.reap();
    this.advance(dt);
    if (player.health <= 0 && this.deadFor === 0) this.die();
  }

  /** Ships cannot pass through each other. Only velocities change, so walls still hold. */
  private bump(): void {
    const { ship, player } = this;
    if (player.health <= 0) return;
    for (const e of this.enemies) {
      const gap = ship.position.subtract(e.position);
      const d = gap.length();
      if (d >= player.radius + e.radius || d < 1e-3) continue;
      gap.scaleInPlace(1 / d);
      const apart = Vector3.Dot(ship.velocity.subtract(e.velocity), gap);
      if (apart >= 5) continue;
      const push = 5 - apart;
      ship.velocity.addInPlace(gap.scale(e.mounted ? push : push / 2));
      if (!e.mounted) e.velocity.subtractInPlace(gap.scale(push / 2));
    }
  }

  private addChaser(position: Vector3): void {
    const e = new Enemy({ kind: 'chaser', position, normal: Vector3.Up() }, this.rng);
    e.onDamage(0, this.ship.position);
    this.enemies.push(e);
  }

  /** The enemy closest to the middle of the view. */
  private updateLock(dt: number): void {
    this.lockIn -= dt;
    if (this.lock && this.lock.health <= 0) this.lock = null;
    if (this.lockIn > 0) return;
    this.lockIn = 0.1;
    this.lock = null;
    const { position, orientation } = this.ship;
    const forward = localAxis(orientation, 0, 0, 1);
    let best = LOCK_COS;
    for (const t of this.targets) {
      if (t.team !== 'enemy' || !t.lockable || t.armored || t.health <= 0) continue;
      const to = t.position.subtract(position);
      const distance = to.length();
      if (distance > LOCK_RANGE) continue;
      to.scaleInPlace(1 / distance);
      const cos = Vector3.Dot(to, forward);
      if (cos <= best) continue;
      if (raycast(this.level.walls, position, to, distance - t.radius) !== null) continue;
      best = cos;
      this.lock = t;
    }
  }

  private collect(dt: number): void {
    const { position } = this.ship;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i]!;
      if (p.away > 0) {
        p.away = Math.max(0, p.away - dt);
        continue;
      }
      if (Vector3.Distance(p.position, position) > PICKUP_REACH) continue;
      if (!this.player.collect(p.kind)) continue;
      this.events.push({ type: 'pickup', kind: p.kind, position: p.position });
      if (p.returns) p.away = PICKUP_RETURN;
      else this.pickups.splice(i, 1);
    }
  }

  /** Remove dead enemies. The array is shared with `world`, so it is edited in place. */
  private reap(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i]!;
      if (e.health > 0) continue;
      this.enemies.splice(i, 1);
      this.kills++;
      const position = e.position.clone();
      this.events.push({ type: 'kill', kind: e.kind, position });
      this.events.push({ type: 'explosion', position, size: e.radius * 3 });
      if (!this.training && this.rng() < e.config.drop) {
        this.pickups.push({ kind: this.drop(), position, away: 0, returns: false });
      }
    }
  }

  /** Drops lean toward what the player is short of. */
  private drop(): PickupKind {
    const { player, rng } = this;
    if (player.health < 45 && rng() < 0.7) return 'health';
    if (player.energy < 30 && rng() < 0.6) return 'energy';
    const kinds = ['health', 'energy', 'homing', 'rockets', 'scatter'] as const;
    return kinds[Math.floor(rng() * kinds.length)]!;
  }

  private advance(dt: number): void {
    const { player, level, boss, doors, events } = this;
    const go = (stage: Stage, checkpoint?: Ring) => {
      this.stage = stage;
      if (checkpoint) this.checkpoint = checkpoint;
      const text = this.objective;
      if (text && stage !== 'escape') events.push({ type: 'message', text });
    };
    const here = () => this.nearestRing();
    switch (this.stage) {
      case 'training':
        if (!this.training!.done) break;
        this.stage = 'done';
        events.push({ type: 'complete' });
        break;
      case 'redKey':
        if (player.keys.has('red')) go('redDoor', here());
        break;
      case 'redDoor':
        if (doors.get('red').opening) go('blueKey', doors.get('red').spec.ring);
        break;
      case 'blueKey':
        if (player.keys.has('blue')) go('blueDoor', here());
        break;
      case 'blueDoor':
        if (doors.get('blue').opening) go('core', doors.get('blue').spec.ring);
        break;
      case 'core':
        if (doors.get('boss').opening) this.checkpoint = doors.get('boss').spec.ring;
        // The door falls shut behind the player.
        if (this.inArena(this.ship.position) && this.arenaDepth() > 5) {
          go('boss');
          doors.get('boss').close();
          boss.start(events);
        }
        break;
      case 'boss':
        if (boss.state !== 'dead') break;
        go('escape', level.arena.path.rings[level.arena.to - 1]!);
        this.projectiles.clear('enemy');
        for (const e of this.enemies) e.health = 0;
        doors.get('exit').released = true;
        this.countdown = PLAYER.escapeSeconds;
        events.push({ type: 'escape' });
        break;
      case 'escape':
        if (player.health <= 0) break;
        this.countdown = Math.max(0, this.countdown - dt);
        if (Vector3.Distance(this.ship.position, level.exit.center) < 12) {
          this.stage = 'done';
          events.push({ type: 'complete' });
        } else if (this.countdown === 0) {
          player.health = 0;
          events.push({ type: 'explosion', position: this.ship.position.clone(), size: 12 });
        }
        break;
      case 'done':
        break;
    }
  }

  private arenaDepth(): number {
    const { ring } = this.level.arena;
    return Vector3.Dot(this.ship.position.subtract(ring.center), ring.forward);
  }

  private nearestRing(): Ring {
    const d = (r: Ring) => Vector3.DistanceSquared(r.center, this.ship.position);
    return this.level.rings.reduce((a, b) => (d(b) < d(a) ? b : a));
  }

  private die(): void {
    this.deaths++;
    this.deadFor = 1e-6;
    this.lock = null;
    const position = this.ship.position.clone();
    this.events.push({ type: 'explosion', position, size: 5 }, { type: 'died' });
  }

  private respawn(): void {
    const { ship, player, doors } = this;
    const { center, forward, up } = this.checkpoint;
    this.deadFor = 0;
    player.revive();
    this.projectiles.clear();
    // Doors are checkpoints too; appear just before them so nobody spawns inside one.
    const door = doors.all.some((d) => d.spec.ring === this.checkpoint);
    ship.position.copyFrom(center).addInPlace(forward.scale(door ? -3 : 0));
    ship.velocity.setAll(0);
    ship.orientation.copyFrom(lookRotation(forward, up));
    this.climb.reset();
    ship.yawRate = ship.pitchRate = ship.rollRate = ship.pendingYaw = ship.pendingPitch = 0;
    if (this.stage === 'boss') {
      this.stage = 'core';
      this.boss.reset();
      doors.get('boss').released = true;
      this.enemies.splice(0);
    }
    if (this.stage === 'escape') this.countdown = PLAYER.escapeSeconds;
    // Hunters lose track, so the player is not attacked while waking up.
    for (const e of this.enemies) e.calm();
    this.events.push({ type: 'respawn' });
  }
}
