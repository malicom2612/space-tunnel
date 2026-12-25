import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { PickupKind } from '../sim/config';
import type { Enemy } from '../sim/enemy';
import type { Game } from '../sim/game';
import { lookRotation } from '../sim/orient';
import { localAxis } from '../sim/ship';
import { GATE_RADIUS, type Training } from '../sim/training';
import { DOOR_COLORS } from '../world/levelVisual';
import { at, TUNNEL, type Rgb } from '../world/path';
import { Batch } from './batch';
import { isMissile, type Flame, type Glow } from './fx';
import type { HullMesh } from './hull';
import {
  buildBeacon,
  buildBoss,
  buildChaser,
  buildDoor,
  buildDrum,
  buildEnergy,
  buildGate,
  buildGunner,
  buildHealth,
  buildKey,
  buildMissile,
  buildTurretBase,
  buildTurretHead,
  buildWeakPoint,
} from './models';

const RANGE = 120;

export const PICKUP_COLORS: Record<PickupKind, Rgb> = {
  health: [0.1, 1.2, 0.35],
  energy: [0.15, 0.9, 1.5],
  homing: [1.3, 0.25, 1.1],
  rockets: [1.5, 0.6, 0.1],
  scatter: [1.4, 1.1, 0.2],
  keyRed: [1.6, 0.08, 0.06],
  keyBlue: [0.1, 0.4, 1.8],
};

/** Eyes: calm, looking, attacking, running away. */
const MOODS: Record<Enemy['state'], Rgb> = {
  patrol: [0.9, 0.55, 0.1],
  search: [1.4, 0.75, 0.05],
  attack: [2, 0.12, 0.05],
  retreat: [0.5, 0.35, 0.9],
};

const scale = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

/** Draws everything in the game that moves, except the player's ship. */
export class Actors {
  readonly flames: Flame[] = [];
  readonly glows: Glow[] = [];
  private readonly batches: Record<string, Batch>;

  constructor(scene: Scene, material: ShaderMaterial) {
    const batch = (name: string, model: HullMesh, capacity: number) =>
      new Batch(scene, name, material, model, capacity);
    this.batches = {
      gunner: batch('gunner', buildGunner(), 32),
      chaser: batch('chaser', buildChaser(), 32),
      turretBase: batch('turretBase', buildTurretBase(), 32),
      turretHead: batch('turretHead', buildTurretHead(), 32),
      boss: batch('boss', buildBoss(), 1),
      weakPoint: batch('weakPoint', buildWeakPoint(), 4),
      missile: batch('missile', buildMissile(), 64),
      health: batch('health', buildHealth(), 32),
      energy: batch('energy', buildEnergy(), 32),
      scatter: batch('scatter', buildDrum(), 32),
      key: batch('key', buildKey(), 2),
      gate: batch('gate', buildGate(), 8),
      beacon: batch('beacon', buildBeacon(), 1),
      door: batch('door', buildDoor(), 16),
    };
  }

  /** `lag` (negative) moves things back to where they are at this frame's exact time. */
  update(game: Game, eye: Vector3, time: number, lag: number): void {
    this.flames.length = 0;
    this.glows.length = 0;
    const near = (p: Vector3) => Vector3.DistanceSquared(p, eye) < RANGE * RANGE;
    for (const e of game.enemies) if (near(e.position)) this.enemy(e, time, lag);
    this.pickups(game, near, time);
    this.missiles(game, lag);
    if (game.training) this.lesson(game.training, eye, time);
    this.doors(game, near, time);
    if (near(game.boss.position)) this.boss(game, time, lag);
    for (const b of Object.values(this.batches)) b.flush();
  }

  private enemy(e: Enemy, time: number, lag: number): void {
    const flash = Math.max(0, 1 - e.sinceHit * 7);
    const mood = scale(MOODS[e.state], 0.8 + e.charge * 2.2);
    const position = e.position.add(e.velocity.scale(lag));
    const facing = lookRotation(e.facing);
    if (e.kind === 'turret') {
      this.batches.turretBase!.add(position, lookRotation(e.normal), 1, mood, flash);
      // It sinks into its base while folded.
      const sunk = e.armored ? Math.min(1, e.stateTime * 4) : 0;
      const head = position.subtract(e.normal.scale(0.8 * sunk));
      this.batches.turretHead!.add(head, facing, 1 - 0.25 * sunk, scale(mood, 1 - sunk), flash);
    } else {
      // Bob and lean, so they look alive and heavy or light.
      const speed = e.velocity.length();
      if (e.kind === 'gunner') position.y += Math.sin(time * 1.9 + e.maxHealth) * 0.08;
      const spin = e.kind === 'chaser' ? time * (2 + speed * 0.5) * (1 + e.charge * 3) : 0;
      const q = facing.multiply(Quaternion.RotationAxis(Vector3.Forward(), spin));
      this.batches[e.kind]!.add(position, q, 1, mood, flash);
      const back = e.facing.scale(-1);
      const color: Rgb = e.kind === 'chaser' ? [2.6, 0.5, 0.2] : [2, 1.1, 0.3];
      if (e.kind === 'chaser') {
        const tail = position.add(back.scale(1));
        this.flames.push({ position: tail, direction: back, power: speed / 14, size: 1.3, color });
      } else {
        for (const s of [-1.08, 1.08]) {
          const pod = position.add(localAxis(facing, s, 0, -0.6));
          this.flames.push({ position: pod, direction: back, power: speed / 12, color });
        }
      }
    }
    if (e.charge > 0.05 && !e.armored) {
      const size = 0.4 + e.charge * (e.kind === 'chaser' ? 1.5 : 0.6);
      const muzzle = position.add(e.facing.scale(e.kind === 'chaser' ? 0.6 : 1.4));
      this.glows.push({ position: muzzle, size, color: scale([1.6, 0.25, 0.08], e.charge) });
    }
  }

  private pickups(game: Game, near: (p: Vector3) => boolean, time: number): void {
    const turn = Quaternion.RotationAxis(Vector3.Up(), time * 1.4);
    game.pickups.forEach((p, i) => {
      if (p.away > 0 || !near(p.position)) return;
      const color = PICKUP_COLORS[p.kind];
      const position = p.position.add(new Vector3(0, Math.sin(time * 2 + i) * 0.12, 0));
      const isKey = p.kind === 'keyRed' || p.kind === 'keyBlue';
      this.glows.push({ position, size: isKey ? 2.4 : 1.5, color: scale(color, 0.3) });
      if (isKey) this.batches.key!.add(position, turn, 1.2, color);
      else if (p.kind === 'homing' || p.kind === 'rockets') {
        // A pair of missiles, nose up.
        const q = turn.multiply(Quaternion.RotationAxis(Vector3.Right(), -Math.PI / 2));
        for (const x of [-0.24, 0.24]) {
          this.batches.missile!.add(position.add(localAxis(turn, x, 0, 0)), q, 1.25, color);
        }
      } else this.batches[p.kind]!.add(position, turn, 1, color);
    });
  }

  /** The next gate or light is bright green; later gates are dim. */
  private lesson({ gates, beacons }: Training, eye: Vector3, time: number): void {
    const pulse = 1 + 0.25 * Math.sin(time * 5);
    gates.forEach((g, i) => {
      const color: Rgb = i === 0 ? [0.25 * pulse, 1.7 * pulse, 0.6 * pulse] : [0.12, 0.3, 0.4];
      this.batches.gate!.add(g.position, lookRotation(g.forward), GATE_RADIUS, color);
    });
    const [b] = beacons;
    if (!b) return;
    const color: Rgb = [1.6 * (1 - b.held) + 0.2, 1.5, 0.3 + 0.5 * b.held];
    const facing = lookRotation(eye.subtract(b.position).normalize());
    this.batches.beacon!.add(b.position, facing, 0.7 + 0.5 * (1 - b.held), color);
    this.glows.push({ position: b.position, size: 2, color: scale(color, 0.35) });
  }

  private missiles(game: Game, lag: number): void {
    const { pool } = game.projectiles;
    for (let i = 0; i < pool.count; i++) {
      const p = pool.at(i);
      if (!isMissile(p.weapon)) continue;
      const position = p.position.add(p.velocity.scale(lag));
      const dir = p.velocity.normalizeToNew();
      const size = p.weapon === 'bossMissile' ? 1.7 : 1;
      const color: Rgb = p.weapon === 'homing' ? [2.4, 0.6, 2.2] : [2.8, 1.1, 0.3];
      this.batches.missile!.add(position, lookRotation(dir), size, color);
      const back = dir.scale(-1);
      const tail = position.add(back.scale(0.5 * size));
      this.flames.push({ position: tail, direction: back, power: 1.4, size, color });
    }
  }

  private doors(game: Game, near: (p: Vector3) => boolean, time: number): void {
    for (const d of game.doors.all) {
      if (d.open >= 1 || !near(d.position)) continue;
      const { ring } = d.spec;
      const eased = d.open * d.open * (3 - 2 * d.open);
      const x = eased * (TUNNEL.halfW + 0.5);
      const pulse = d.opening ? 2 : 1.1 + 0.5 * Math.sin(time * 3);
      const color = scale(DOOR_COLORS[d.kind], pulse);
      const q = lookRotation(ring.forward, ring.up);
      const over = q.multiply(Quaternion.RotationAxis(Vector3.Forward(), Math.PI));
      this.batches.door!.add(at(ring, -x, 0), q, 1, color);
      this.batches.door!.add(at(ring, x, 0), over, 1, color);
    }
  }

  private boss({ boss }: Game, time: number, lag: number): void {
    if (boss.state === 'dead') return;
    const move = boss.velocity.scale(lag);
    const position = boss.position.add(move);
    const angry = 0.8 + boss.charge * 3 + (boss.state === 'stagger' ? Math.sin(time * 40) : 0);
    const glow: Rgb = boss.state === 'asleep' ? [0.15, 0.05, 0.02] : scale([2, 0.35, 0.08], angry);
    const hit = Math.min(...boss.weakPoints.map((w) => w.sinceHit));
    this.batches.boss!.add(position, boss.orientation, 1, glow, Math.max(0, 0.3 - hit * 4));
    for (const w of boss.weakPoints) {
      const p = w.position.add(move);
      const open = !w.armored && w.health > 0;
      const pulse = 1 + 0.45 * Math.sin(time * 7);
      const color: Rgb = open ? [1.9 * pulse, 1.1 * pulse, 0.15] : [0.04, 0.03, 0.03];
      const flash = Math.max(0, 1 - w.sinceHit * 8);
      this.batches.weakPoint!.add(p, boss.orientation, w.radius, color, flash);
      if (open) this.glows.push({ position: p, size: w.radius * 2.1, color: [0.6, 0.32, 0.05] });
      // Wrecked ones keep burning.
      if (w.health <= 0) {
        this.flames.push({
          position: p,
          direction: Vector3.Up(),
          power: 0.9 + 0.3 * Math.sin(time * 13 + p.x),
          size: 2.4,
          color: [1.6, 0.6, 0.15],
        });
      }
    }
    const down = localAxis(boss.orientation, 0, -1, 0);
    const jet = position.add(down.scale(4.3));
    this.flames.push({
      position: jet,
      direction: down,
      power: 1.2,
      size: 3.4,
      color: [2.4, 0.8, 0.2],
    });
    if (boss.charge > 0) {
      const size = 3 + boss.charge * 4;
      this.glows.push({ position, size, color: scale([1.4, 0.25, 0.06], boss.charge) });
    }
  }
}
