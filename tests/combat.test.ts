import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { beforeEach, describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/core/rng';
import { createInputState } from '../src/input/inputState';
import { makeTriangle, type Triangle } from '../src/sim/collision';
import { ENEMIES, PLAYER, WEAPONS } from '../src/sim/config';
import type { GameEvent } from '../src/sim/events';
import { damage, heal, type Target, type Team } from '../src/sim/health';
import { Player } from '../src/sim/player';
import { Pool } from '../src/sim/pool';
import { Projectiles, raySphere, turnToward } from '../src/sim/projectiles';
import { createShip } from '../src/sim/ship';

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const DT = 1 / 120;

function dummy(position: Vector3, team: Team = 'enemy', health = 100): Target {
  return {
    team,
    position,
    velocity: v(0, 0, 0),
    radius: 1,
    health,
    maxHealth: health,
    armored: false,
    lockable: true,
    sinceHit: Infinity,
    onDamage: () => {},
  };
}

/** A big wall at z = `z`, facing -z. */
const wall = (z: number): Triangle[] => [
  makeTriangle(v(-50, -50, z), v(-50, 50, z), v(50, 50, z))!,
  makeTriangle(v(-50, -50, z), v(50, 50, z), v(50, -50, z))!,
];

describe('health', () => {
  it('never goes below zero, and armour blocks everything', () => {
    const t = dummy(v(0, 0, 0));
    expect(damage(t, 30, v(0, 0, 0))).toBe(30);
    t.armored = true;
    expect(damage(t, 30, v(0, 0, 0))).toBe(0);
    t.armored = false;
    expect(damage(t, 500, v(0, 0, 0))).toBe(70);
    expect(t.health).toBe(0);
    expect(damage(t, 5, v(0, 0, 0))).toBe(0);
  });

  it('heals up to the maximum', () => {
    const t = dummy(v(0, 0, 0));
    expect(heal(t, 10)).toBe(false);
    damage(t, 20, v(0, 0, 0));
    expect(heal(t, 50)).toBe(true);
    expect(t.health).toBe(100);
  });
});

describe('pool', () => {
  it('reuses its objects and refuses when full', () => {
    const pool = new Pool(2, () => ({ n: 0 }));
    const a = pool.take()!;
    pool.take();
    expect(pool.take()).toBeNull();
    pool.remove(0);
    expect(pool.count).toBe(1);
    expect(pool.take()).toBe(a);
  });
});

describe('projectiles', () => {
  let events: GameEvent[];
  beforeEach(() => (events = []));
  const run = (p: Projectiles, targets: Target[], seconds: number) => {
    for (let t = 0; t < seconds; t += DT) p.step(targets, DT);
  };

  it('finds the first hit on a sphere', () => {
    expect(raySphere(v(0, 0, 0), v(0, 0, 1), v(0, 0, 5), 1)).toBeCloseTo(4);
    expect(raySphere(v(0, 0, 0), v(0, 0, 1), v(2, 0, 5), 1)).toBe(Infinity);
    expect(raySphere(v(0, 0, 0), v(0, 0, 1), v(0, 0, -5), 1)).toBe(Infinity);
  });

  it('hits the nearest enemy, never its own team', () => {
    const p = new Projectiles([], events);
    const friend = dummy(v(0, 0, 5), 'player');
    const near = dummy(v(0, 0, 10));
    const far = dummy(v(0, 0, 14));
    p.spawn('laser', 'player', v(0, 0, 0), v(0, 0, 1));
    run(p, [far, friend, near], 1);
    expect([friend.health, near.health, far.health]).toEqual([
      100,
      100 - WEAPONS.laser.damage,
      100,
    ]);
    expect(p.pool.count).toBe(0);
  });

  it('is stopped by walls, and so are explosions', () => {
    const p = new Projectiles(wall(8), events);
    const behind = dummy(v(0, 0, 10));
    const beside = dummy(v(3, 0, 6));
    p.spawn('rocket', 'player', v(0, 0, 0), v(0, 0, 1));
    run(p, [behind, beside], 1);
    expect(behind.health).toBe(100);
    expect(beside.health).toBeLessThan(100);
    expect(events.map((e) => e.type)).toEqual(['wallHit', 'explosion']);
  });

  it('homing missiles curve to their target; rockets do not', () => {
    for (const [weapon, hit] of [
      ['homing', true],
      ['rocket', false],
    ] as const) {
      const p = new Projectiles([], events);
      const t = dummy(v(12, 6, 25));
      p.spawn(weapon, 'player', v(0, 0, 0), v(0, 0, 1), t);
      run(p, [t], 3);
      expect(t.health < 100).toBe(hit);
    }
  });

  it('turns by no more than the allowed angle, also from directly behind', () => {
    const d = v(0, 0, 2);
    turnToward(d, v(0, 0, -1), 0.1);
    expect(d.length()).toBeCloseTo(2);
    expect(Math.acos(d.z / 2)).toBeCloseTo(0.1);
  });
});

describe('player', () => {
  const setup = () => {
    const events: GameEvent[] = [];
    const projectiles = new Projectiles([], events);
    const player = new Player(createShip(), projectiles, events, mulberry32(1));
    const input = createInputState();
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += DT) player.step(input, null, DT);
    };
    return { events, projectiles, player, input, run };
  };

  it('spends energy on the laser, runs dry and recovers', () => {
    const { player, input, run } = setup();
    input.fire = true;
    run(15);
    expect(player.energy).toBeLessThan(WEAPONS.laser.energy! * 2);
    input.fire = false;
    run(12);
    expect(player.energy).toBe(PLAYER.energy);
  });

  it('spends ammo on the secondary weapon and reports when it is empty', () => {
    const { player, input, events, run } = setup();
    player.ammo.homing = 2;
    input.fire2 = true;
    run(5);
    expect(player.ammo.homing).toBe(0);
    expect(events.filter((e) => e.type === 'fire').length).toBe(2);
    input.fire2 = false;
    run(0.1);
    input.fire2 = true;
    run(1);
    expect(events.filter((e) => e.type === 'empty').length).toBe(1);
  });

  it('switches to weapons that have ammo', () => {
    const { player, input, run } = setup();
    player.ammo.rocket = 0;
    input.cycle = 1;
    run(DT);
    expect(player.secondary).toBe('scatter');
    expect(input.cycle).toBe(0);
  });

  it('leaves pickups it has no room for', () => {
    const { player } = setup();
    expect(player.collect('health')).toBe(false);
    player.health = 50;
    expect(player.collect('health')).toBe(true);
    expect(player.health).toBe(50 + PLAYER.pickups.health);
    player.ammo.rocket = PLAYER.ammoMax.rocket;
    expect(player.collect('rockets')).toBe(false);
    expect(player.collect('keyRed')).toBe(true);
    expect(player.keys.has('red')).toBe(true);
  });
});

it('enemy configs only name weapons that exist', () => {
  for (const e of Object.values(ENEMIES)) {
    if (e.weapon) expect(WEAPONS).toHaveProperty(e.weapon);
    else expect(e.ram).toBeDefined();
  }
});
