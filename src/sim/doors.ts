import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { doorTriangles, type DoorKind, type DoorSpec } from '../world/plan';
import type { Level } from '../world/station';
import type { Triangle } from './collision';
import type { GameEvent } from './events';
import type { KeyColor } from './player';

const OPEN_DISTANCE = 9;
const OPEN_TIME = 0.7;

export class Door {
  readonly kind: DoorKind;
  readonly position: Vector3;
  /** 0 closed .. 1 open. */
  open = 0;
  opening = false;
  /** Blue and red need a key; boss and exit are released by the story. */
  released: boolean;
  private readonly triangles: Triangle[];
  private told = false;

  constructor(readonly spec: DoorSpec) {
    this.kind = spec.kind;
    this.position = spec.ring.center;
    this.triangles = doorTriangles(spec.ring);
    this.released = spec.kind === 'boss';
  }

  get solid(): readonly Triangle[] {
    return this.open < 0.75 ? this.triangles : [];
  }

  close(): void {
    this.opening = false;
    this.released = false;
  }

  /** Returns true when the way became free or blocked. */
  step(player: Vector3, keys: ReadonlySet<KeyColor>, events: GameEvent[], dt: number): boolean {
    const near = Vector3.Distance(player, this.position) < OPEN_DISTANCE;
    if (!this.opening && near) {
      const key = this.kind === 'red' || this.kind === 'blue' ? this.kind : null;
      if (this.released || (key && keys.has(key))) {
        this.opening = true;
        events.push({ type: 'door', position: this.position });
      } else if (!this.told) {
        const text = key ? `Locked: find the ${key} key` : 'Locked';
        events.push({ type: 'locked', text });
      }
      this.told = true;
    }
    if (!near) this.told = false;
    const before = this.open < 0.75;
    const goal = this.opening ? 1 : 0;
    const step = dt / OPEN_TIME;
    this.open += Math.max(-step, Math.min(step, goal - this.open));
    return before !== this.open < 0.75;
  }
}

export class Doors {
  readonly all: Door[];

  constructor(private readonly level: Level) {
    this.all = level.doors.map((d) => new Door(d));
    this.apply();
  }

  get(kind: DoorKind): Door {
    return this.all.find((d) => d.kind === kind)!;
  }

  readonly passable = (index: number): boolean => this.all[index]!.solid.length === 0;

  step(player: Vector3, keys: ReadonlySet<KeyColor>, events: GameEvent[], dt: number): void {
    let changed = false;
    for (const d of this.all) changed = d.step(player, keys, events, dt) || changed;
    if (changed) this.apply();
  }

  private apply(): void {
    this.level.walls.extra = this.all.flatMap((d) => d.solid);
  }
}
