import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Rng } from '../core/rng';
import type { EnemySpawn } from '../world/station';
import { moveSphere, raycast, type Walls } from './collision';
import {
  ENEMIES,
  PLAYER,
  WEAPONS,
  type EnemyConfig,
  type EnemyKind,
  type WeaponKind,
} from './config';
import type { GameEvent } from './events';
import { damage, type Target } from './health';
import { detour, type NavGraph } from './nav';
import { scatter, turnToward, type Projectiles } from './projectiles';

export type EnemyState = 'patrol' | 'search' | 'attack' | 'retreat';

/** What enemies can see of the game. */
export interface EnemyWorld {
  walls: Walls;
  nav: NavGraph;
  /** Can enemies fly through this door right now? */
  passable: (door: number) => boolean;
  player: Target;
  enemies: readonly Enemy[];
  projectiles: Projectiles;
  events: GameEvent[];
  rng: Rng;
  /** Gentler enemies: worse aim, slower fire, longer warnings. */
  easy: boolean;
}

const LOOK_INTERVAL = 0.15;
/** How long it keeps looking after losing the player. */
const SEARCH_TIME = 8;
const PATROL_REACH = 18;

export class Enemy implements Target {
  readonly team = 'enemy';
  readonly lockable = true;
  readonly config: EnemyConfig;
  readonly kind: EnemyKind;
  readonly position: Vector3;
  readonly velocity = Vector3.Zero();
  /** Unit vector it faces. */
  readonly facing: Vector3;
  /** Surface normal of a turret's mount. */
  readonly normal: Vector3;
  readonly radius: number;
  readonly maxHealth: number;
  health: number;
  armored = false;
  sinceHit = Infinity;
  state: EnemyState = 'patrol';
  /** Seconds in the current state. */
  stateTime = 0;
  /** 0..1 while it is about to ram or fire, for the warning glow. */
  charge = 0;
  private sees = false;
  private seenFor = 0;
  private lostFor = 0;
  private lookIn: number;
  private readonly lastSeen = new Vector3();
  private readonly home: Vector3;
  private route: number[] = [];
  private wait: number;
  private shotsLeft = 0;
  private strafe = 1;
  private strafeFor = 0;
  private ram: 'none' | 'windup' | 'dash' = 'none';
  private ramTime = 0;
  private readonly ramDir = new Vector3();
  private retreated = false;

  constructor(spawn: EnemySpawn, rng: Rng) {
    this.kind = spawn.kind;
    this.config = ENEMIES[spawn.kind];
    this.radius = this.config.radius;
    this.maxHealth = this.health = this.config.health;
    this.normal = spawn.normal.clone();
    // A turret's body sits just off its wall.
    const lift = this.mounted ? this.radius * 0.7 : 0;
    this.position = spawn.position.add(spawn.normal.scale(lift));
    this.home = this.position.clone();
    this.facing = this.mounted ? spawn.normal.clone() : new Vector3(0, 0, 1);
    this.lookIn = rng() * LOOK_INTERVAL;
    this.wait = this.config.interval * (0.5 + rng() * 0.5);
  }

  get mounted(): boolean {
    return this.config.speed === 0;
  }

  onDamage(_amount: number, from: Vector3): void {
    // Being shot gives the shooter away.
    if (this.state === 'patrol' || this.state === 'search') {
      this.lastSeen.copyFrom(from);
      if (this.state === 'patrol') this.enter('search');
    }
  }

  /** The player's guns went off nearby. */
  hear(at: Vector3, world: EnemyWorld): void {
    if (this.state !== 'patrol') return;
    if (Vector3.Distance(at, this.position) > this.config.hearing) return;
    // Sound follows the tunnels; it does not pass through the hull.
    const { nav } = world;
    const steps = nav.route(nav.nearest(this.position), nav.nearest(at), world.passable).length;
    if (steps === 0 || steps * 4 > this.config.hearing * 1.5) return;
    this.lastSeen.copyFrom(at);
    this.enter('search');
  }

  private enter(state: EnemyState): void {
    this.state = state;
    this.stateTime = 0;
    this.route = [];
    this.ram = 'none';
    this.charge = 0;
    this.armored = false;
  }

  /** Back to patrol, as if nothing happened. */
  calm(): void {
    this.sees = false;
    this.seenFor = 0;
    this.enter('patrol');
  }

  step(world: EnemyWorld, dt: number): void {
    this.sinceHit += dt;
    this.stateTime += dt;
    this.look(world, dt);
    if (this.mounted) this.stepTurret(world, dt);
    else this.stepFlyer(world, dt);
  }

  /** Line of sight, a few times a second. */
  private look(world: EnemyWorld, dt: number): void {
    const { player } = world;
    this.lookIn -= dt;
    if (this.lookIn <= 0) {
      this.lookIn += LOOK_INTERVAL;
      this.sees = false;
      const to = player.position.subtract(this.position);
      const distance = to.length();
      if (player.health > 0 && distance < this.config.sight) {
        to.scaleInPlace(1 / Math.max(distance, 1e-6));
        const cone = Math.cos((this.config.sightAngle * Math.PI) / 180);
        const aware = this.state !== 'patrol' || Vector3.Dot(to, this.facing) > cone;
        this.sees = aware && raycast(world.walls, this.position, to, distance) === null;
      }
    }
    if (this.sees) {
      this.lastSeen.copyFrom(player.position);
      this.seenFor += dt;
      this.lostFor = 0;
    } else {
      this.seenFor = 0;
      this.lostFor += dt;
    }
    if ((this.state === 'patrol' || this.state === 'search') && this.sees) {
      if (this.seenFor < this.config.reaction) return;
      this.enter('attack');
      this.wait = Math.min(this.wait, 0.4);
      const position = this.position.clone();
      world.events.push({ type: 'alert', kind: this.kind, position });
    } else if (this.state === 'attack' && this.lostFor > 1.2 && this.ram === 'none') {
      this.enter('search');
    }
  }

  // --- Turret: fixed to a wall, short bursts, folds into its armour when hurt. ---

  private stepTurret(world: EnemyWorld, dt: number): void {
    const { player } = world;
    switch (this.state) {
      case 'patrol': {
        // Sweep slowly around the mount's normal.
        const a = this.stateTime * 0.6;
        const side = Vector3.Cross(this.normal, Math.abs(this.normal.y) < 0.9 ? UP : RIGHT);
        const other = Vector3.Cross(this.normal, side);
        const goal = this.normal
          .add(side.scaleInPlace(Math.cos(a) * 0.8))
          .addInPlace(other.scaleInPlace(Math.sin(a) * 0.8));
        this.face(goal, dt * 0.4);
        break;
      }
      case 'search':
        this.face(this.lastSeen.subtract(this.position), dt * 0.7);
        if (this.stateTime > SEARCH_TIME) this.enter('patrol');
        break;
      case 'attack':
        this.face(this.lead(player), dt);
        this.shoot(world, dt);
        if (this.shouldRetreat()) {
          this.enter('retreat');
          this.armored = true;
        }
        break;
      case 'retreat':
        this.face(this.normal, dt * 2);
        if (this.stateTime > this.config.retreatTime) this.enter('search');
        break;
    }
  }

  // --- Flyers: the gunner keeps its distance, the chaser rams. -------------------

  private stepFlyer(world: EnemyWorld, dt: number): void {
    const { config } = this;
    const { player } = world;
    const wish = new Vector3();
    let speed = config.speed;
    switch (this.state) {
      case 'patrol':
        speed *= 0.5;
        this.patrol(world, wish);
        if (wish.lengthSquared() > 0.01) this.face(wish, dt * 0.6);
        break;
      case 'search':
        this.follow(world, this.lastSeen, wish);
        this.face(this.lostFor < 1 || wish.lengthSquared() < 0.01 ? this.toLastSeen() : wish, dt);
        if (this.stateTime > SEARCH_TIME) this.enter('patrol');
        break;
      case 'attack':
        if (config.ram) {
          if (this.stepRam(world, wish, dt)) return;
        } else {
          this.keepRange(player, wish, dt, world.rng);
          this.face(this.lead(player), dt);
          this.shoot(world, dt);
        }
        if (this.shouldRetreat()) this.enter('retreat');
        break;
      case 'retreat':
        this.flee(world, wish);
        this.face(config.ram ? wish : this.toLastSeen(), dt);
        if (this.stateTime > config.retreatTime) this.enter(this.sees ? 'attack' : 'search');
        break;
    }
    this.avoid(world, wish);
    const amount = wish.length();
    if (amount > 1) wish.scaleInPlace(1 / amount);
    this.steer(wish.scaleInPlace(speed), config.acceleration, world.walls, dt);
  }

  private steer(target: Vector3, rate: number, walls: Walls, dt: number): void {
    target.subtractInPlace(this.velocity).scaleInPlace(1 - Math.exp(-rate * dt));
    this.velocity.addInPlace(target);
    moveSphere(walls, this.position, this.velocity, this.radius, dt);
  }

  private toLastSeen(): Vector3 {
    return this.lastSeen.subtract(this.position);
  }

  private face(dir: Vector3, dt: number): void {
    turnToward(this.facing, dir, this.config.turnRate * dt);
  }

  /** Wander between waypoints near home. */
  private patrol(world: EnemyWorld, wish: Vector3): void {
    const { nav, rng } = world;
    if (this.route.length === 0) {
      const near = nav.nodes.filter(
        (n) => Vector3.Distance(n.position, this.home) < PATROL_REACH && n.links.length > 0,
      );
      const goal = near[Math.floor(rng() * near.length)];
      if (!goal) return;
      this.route = nav.route(nav.nearest(this.position), goal.id, world.passable);
    }
    this.along(world, wish);
  }

  /** Fly to `goal`: straight when it is in view, else by waypoints. */
  private follow(world: EnemyWorld, goal: Vector3, wish: Vector3): void {
    const to = goal.subtract(this.position);
    const distance = to.length();
    if (distance < 2.5) {
      this.route = [];
      return;
    }
    if (this.sees) {
      wish.copyFrom(to.scaleInPlace(1 / distance));
      return;
    }
    if (this.route.length === 0) {
      const { nav } = world;
      this.route = nav.route(nav.nearest(this.position), nav.nearest(goal), world.passable);
      // Already at the last waypoint: cover the rest directly.
      if (this.route.length <= 1) {
        this.route = [];
        wish.copyFrom(to.scaleInPlace(1 / distance));
        return;
      }
    }
    this.along(world, wish);
  }

  private along(world: EnemyWorld, wish: Vector3): void {
    const { nodes } = world.nav;
    while (this.route.length > 0) {
      const next = nodes[this.route[0]!]!.position;
      if (Vector3.Distance(next, this.position) > 1.8) {
        next.subtractToRef(this.position, wish);
        wish.copyFrom(detour(world.walls, this.position, wish.normalize()));
        return;
      }
      this.route.shift();
    }
  }

  private keepRange(player: Target, wish: Vector3, dt: number, rng: Rng): void {
    const to = player.position.subtract(this.position);
    const distance = to.length() || 1;
    to.scaleInPlace(1 / distance);
    const [near = 0, far = 0] = this.config.range;
    if (distance > far) wish.addInPlace(to);
    else if (distance < near) wish.subtractInPlace(to);
    this.strafeFor -= dt;
    if (this.strafeFor <= 0) {
      this.strafeFor = 1.2 + rng() * 1.6;
      this.strafe = rng() < 0.5 ? -1 : 1;
    }
    const side = Vector3.Cross(Math.abs(to.y) < 0.9 ? UP : RIGHT, to).normalize();
    const lift = Vector3.Cross(to, side);
    wish.addInPlace(side.scaleInPlace(this.strafe * 0.7));
    wish.addInPlace(lift.scaleInPlace(Math.sin(this.stateTime * 1.3) * 0.4));
  }

  private shouldRetreat(): boolean {
    if (this.retreated || this.health > this.maxHealth * this.config.retreatBelow) return false;
    this.retreated = true;
    return true;
  }

  private flee(world: EnemyWorld, wish: Vector3): void {
    if (this.route.length === 0) {
      const { nav } = world;
      const from = nav.nearest(this.position);
      const away = (id: number) => Vector3.Distance(nav.nodes[id]!.position, world.player.position);
      // Walk a few links, each time to the neighbour farthest from the player.
      let at = from;
      const seen = new Set([at]);
      for (let i = 0; i < 4; i++) {
        const next = nav.nodes[at]!.links.filter(
          (l) => !seen.has(l.to) && (l.door < 0 || world.passable(l.door)),
        ).sort((a, b) => away(b.to) - away(a.to))[0];
        if (!next) break;
        at = next.to;
        seen.add(at);
        this.route.push(at);
      }
    }
    this.along(world, wish);
    if (wish.lengthSquared() < 0.01) {
      this.position.subtractToRef(world.player.position, wish);
      wish.normalize();
    }
  }

  /** Keep apart from other enemies. */
  private avoid(world: EnemyWorld, wish: Vector3): void {
    for (const other of world.enemies) {
      if (other === this) continue;
      const gap = this.position.subtract(other.position);
      const reach = this.radius + other.radius + 1.4;
      const d = gap.length();
      if (d < reach && d > 1e-3) wish.addInPlace(gap.scaleInPlace((1.5 * (reach - d)) / reach / d));
    }
  }

  /** Where to aim so the shot meets the target. */
  private lead(target: Target): Vector3 {
    const to = target.position.subtract(this.position);
    const speed = WEAPONS[(this.config.weapon ?? 'gunnerShot') as WeaponKind].speed;
    // Not perfect on purpose: dodging must pay off.
    return to.addInPlace(target.velocity.scale((to.length() / speed) * 0.75));
  }

  private shoot(world: EnemyWorld, dt: number): void {
    const { config } = this;
    if (!config.weapon) return;
    this.wait -= dt;
    this.charge = this.shotsLeft > 0 ? 1 : Math.max(0, 1 - this.wait / 0.45);
    if (this.wait > 0) return;
    if (this.shotsLeft === 0) {
      const to = this.toLastSeen().normalize();
      if (!this.sees || Vector3.Dot(to, this.facing) < 0.94) return;
      this.shotsLeft = config.burst;
    }
    const weapon = config.weapon as WeaponKind;
    const dir = scatter(
      this.facing,
      (config.aimError * (world.easy ? PLAYER.easy.aimError : 1) * Math.PI) / 180,
      world.rng,
    );
    const from = this.position.add(this.facing.scale(this.radius + 0.35));
    world.projectiles.spawn(weapon, 'enemy', from, dir);
    world.events.push({ type: 'fire', weapon, position: from, player: false });
    this.shotsLeft--;
    this.wait =
      this.shotsLeft > 0
        ? config.burstGap
        : config.interval * (0.85 + world.rng() * 0.3) * (world.easy ? PLAYER.easy.interval : 1);
  }

  /** Returns true while the dash itself moves the enemy. */
  private stepRam(world: EnemyWorld, wish: Vector3, dt: number): boolean {
    const ram = this.config.ram!;
    const { player } = world;
    const to = player.position.subtract(this.position);
    const distance = to.length() || 1;
    this.ramTime += dt;
    if (this.ram === 'none') {
      this.wait -= dt;
      this.face(to, dt);
      const inReach = this.sees && distance < this.config.range[1]!;
      if (!inReach || this.wait > 0) {
        this.follow(world, this.lastSeen, wish);
        // Weave, so it is not a straight line to shoot at.
        const side = Vector3.Cross(Math.abs(to.y) < 0.9 * distance ? UP : RIGHT, to).normalize();
        wish.addInPlace(side.scaleInPlace(Math.sin(this.stateTime * 4) * 0.6));
        return false;
      }
      this.ram = 'windup';
      this.ramTime = 0;
      world.events.push({ type: 'windup', position: this.position.clone() });
    }
    if (this.ram === 'windup') {
      const windup = ram.windup * (world.easy ? PLAYER.easy.windup : 1);
      this.charge = Math.min(1, this.ramTime / windup);
      this.face(to, dt * 2);
      if (this.ramTime >= windup) {
        this.ram = 'dash';
        this.ramTime = 0;
        // The direction is fixed now: sidestepping works.
        this.ramDir.copyFrom(to.addInPlace(player.velocity.scale(0.15)).normalize());
        this.facing.copyFrom(this.ramDir);
      }
      return false;
    }
    this.steer(this.ramDir.scale(ram.speed), 12, world.walls, dt);
    const touch = this.radius + player.radius + 0.15;
    if (distance < touch) {
      damage(player, ram.damage, this.position);
      const { position } = this;
      world.events.push({ type: 'hit', position: position.clone(), player: false, armored: false });
      player.velocity.addInPlace(this.ramDir.scale(9));
    }
    if (distance < touch || this.ramTime > ram.time || this.velocity.length() < ram.speed * 0.15) {
      this.wait = this.config.interval;
      this.enter('retreat');
    }
    return true;
  }
}

const UP = Vector3.Up();
const RIGHT = Vector3.Right();
