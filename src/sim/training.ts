import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { mulberry32 } from '../core/rng';
import { at, type Room } from '../world/path';
import { PLAYER } from './config';
import { Enemy } from './enemy';
import type { GameEvent } from './events';
import type { Player } from './player';
import { localAxis, type Ship } from './ship';

export type LessonId = 'fly' | 'turn' | 'climb' | 'course' | 'laser' | 'moving' | 'missiles';

export const LESSONS: readonly LessonId[] = [
  'fly',
  'turn',
  'climb',
  'course',
  'laser',
  'moving',
  'missiles',
];

/** A ring to fly through. */
export interface Gate {
  position: Vector3;
  /** Unit vector through the hole. */
  forward: Vector3;
}

/** A light to look at. */
export interface Beacon {
  position: Vector3;
  /** 0..1: how long it has been held in the sight. */
  held: number;
}

export const GATE_RADIUS = 2.6;
const HOLD_SECONDS = 0.7;
const HOLD_COS = Math.cos(0.11);
const PAUSE = 1.1;

/** Room coordinates: right, up, along. */
type Spot = [x: number, y: number, z: number];
const STRAIGHT: Spot[] = [
  [0, 0, 16],
  [0, 0, 24],
  [0, 0, 32],
];
const COURSE: Spot[] = [
  [7, 0, 25],
  [6, 5, 35],
  [-5, 2, 40],
  [-7, -5, 28],
  [-3, 0, 14],
  [5, 0, 10],
];
/** Degrees right and up of the first view. Every other one is back at the horizon. */
const SIDEWAYS: [number, number][] = [
  [45, 0],
  [-45, 0],
  [120, 0],
  [0, 0],
];
const UP_DOWN: [number, number][] = [
  [0, 20],
  [0, 0],
  [0, -20],
  [0, 0],
  [25, 35],
];

/** Teaches the controls in an empty hall, one thing at a time. Nothing here shoots back. */
export class Training {
  private index = 0;
  /** What is left to do in this lesson, in order. */
  readonly gates: Gate[] = [];
  readonly beacons: Beacon[] = [];
  /** Drones made for this lesson; the game removes them from its list when destroyed. */
  private drones: { enemy: Enemy; home: Vector3; swing: number }[] = [];
  private total = 0;
  private wait = 0;
  private time = 0;
  private started = false;
  done = false;
  skipped = 0;

  constructor(private readonly room: Room) {}

  get start(): Vector3 {
    return at(this.room.ring, 0, 0, 7);
  }

  get lesson(): LessonId {
    return LESSONS[this.index]!;
  }

  get number(): number {
    return this.index + 1;
  }

  /** Finished and total parts of this lesson. */
  get progress(): [number, number] {
    const drones = this.drones.filter((d) => d.enemy.health > 0).length;
    return [this.total - this.gates.length - this.beacons.length - drones, this.total];
  }

  /** What to fly to or look at now. */
  get goal(): Vector3 | null {
    return (
      this.gates[0]?.position ??
      this.beacons[0]?.position ??
      this.drones.find((d) => d.enemy.health > 0)?.enemy.position ??
      null
    );
  }

  skip(enemies: Enemy[], events: GameEvent[]): void {
    if (this.done || this.wait > 0) return;
    this.skipped++;
    this.finish(enemies, events);
  }

  private finish(enemies: Enemy[], events: GameEvent[]): void {
    this.gates.length = this.beacons.length = this.drones.length = 0;
    enemies.length = 0;
    this.wait = PAUSE;
    events.push({ type: 'cue', big: true });
  }

  private spot([x, y, z]: Spot): Vector3 {
    return at(this.room.ring, x, y, z);
  }

  private addGates(spots: Spot[], from: Vector3): void {
    for (const s of spots) {
      const position = this.spot(s);
      const before = this.gates[this.gates.length - 1]?.position ?? from;
      this.gates.push({ position, forward: position.subtract(before).normalize() });
    }
  }

  /** Around the ship, starting from the direction with the most room. */
  private addBeacons(angles: [number, number][], ship: Ship): void {
    const { ring, length } = this.room;
    const base = at(ring, 0, 0, length / 2).subtract(ship.position);
    base.y = 0;
    if (base.length() < 6) {
      base.copyFrom(localAxis(ship.orientation, 0, 0, 1));
      base.y = 0;
    }
    if (base.length() < 0.1) base.copyFrom(ring.forward);
    const heading = Math.atan2(base.x, base.z);
    for (const [side, up] of angles) {
      const a = heading + (side * Math.PI) / 180;
      const b = (up * Math.PI) / 180;
      const dir = new Vector3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b));
      this.beacons.push({ position: ship.position.add(dir.scaleInPlace(12)), held: 0 });
    }
  }

  private addDrones(kind: 'gunner' | 'chaser', spots: Spot[], swing: number, enemies: Enemy[]) {
    for (const s of spots) {
      const home = this.spot(s);
      const spawn = { kind, position: home, normal: Vector3.Up() };
      const enemy = new Enemy(spawn, mulberry32(this.drones.length + 1));
      this.drones.push({ enemy, home, swing });
      enemies.push(enemy);
    }
  }

  private begin(ship: Ship, enemies: Enemy[]): void {
    switch (this.lesson) {
      case 'fly':
        this.addGates(STRAIGHT, this.start);
        break;
      case 'turn':
        this.addBeacons(SIDEWAYS, ship);
        break;
      case 'climb':
        this.addBeacons(UP_DOWN, ship);
        break;
      case 'course':
        this.addGates(COURSE, ship.position);
        break;
      case 'laser':
        this.addDrones('gunner', [[-7, 0, 26], [7, 4, 30], [0, -5, 36]], 0, enemies); // prettier-ignore
        break;
      case 'moving':
        this.addDrones('chaser', [[0, 2, 14], [0, 5, 26], [0, -3, 36]], 6, enemies); // prettier-ignore
        break;
      case 'missiles':
        this.addDrones('gunner', [[-8, 3, 16], [8, -2, 30]], 2, enemies); // prettier-ignore
        break;
    }
    this.total = this.gates.length + this.beacons.length + this.drones.length;
  }

  step(ship: Ship, player: Player, enemies: Enemy[], events: GameEvent[], dt: number): void {
    if (this.done) return;
    this.time += dt;
    if (this.wait > 0) {
      this.wait -= dt;
      if (this.wait > 0) return;
      if (this.index === LESSONS.length - 1) {
        this.done = true;
        return;
      }
      this.index++;
      this.started = false;
    }
    if (!this.started) {
      this.started = true;
      this.begin(ship, enemies);
    }

    const gate = this.gates[0];
    if (gate && Vector3.Distance(gate.position, ship.position) < GATE_RADIUS) {
      this.gates.shift();
      events.push({ type: 'cue', big: false });
    }
    const beacon = this.beacons[0];
    if (beacon) {
      const to = beacon.position.subtract(ship.position).normalize();
      const on = Vector3.Dot(to, localAxis(ship.orientation, 0, 0, 1)) > HOLD_COS;
      beacon.held = Math.max(0, beacon.held + (on ? dt : -dt) / HOLD_SECONDS);
      if (beacon.held >= 1) {
        this.beacons.shift();
        events.push({ type: 'cue', big: false });
      }
    }
    this.drones.forEach(({ enemy, home, swing }, i) => {
      enemy.sinceHit += dt;
      const pace = 0.9;
      const { right } = this.room.ring;
      const phase = this.time * pace + i * 2;
      enemy.position.copyFrom(home).addInPlace(right.scale(Math.sin(phase) * swing));
      enemy.velocity.copyFrom(right).scaleInPlace(Math.cos(phase) * swing * pace);
      enemy.facing.copyFrom(ship.position).subtractInPlace(enemy.position).normalize();
    });
    if (this.lesson === 'missiles') {
      // Nothing but missiles works here, and they never run out.
      player.energy = 0;
      for (const kind of ['homing', 'rocket', 'scatter'] as const) {
        player.ammo[kind] = Math.max(player.ammo[kind], PLAYER.ammo[kind]);
      }
    }
    const [finished, total] = this.progress;
    if (finished === total) this.finish(enemies, events);
  }
}
