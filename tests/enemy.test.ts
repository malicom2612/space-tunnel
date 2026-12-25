import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/core/rng';
import type { EnemyKind } from '../src/sim/config';
import { Enemy, type EnemyWorld } from '../src/sim/enemy';
import type { GameEvent } from '../src/sim/events';
import { damage, type Target } from '../src/sim/health';
import { NavGraph } from '../src/sim/nav';
import { Projectiles } from '../src/sim/projectiles';
import { TriangleGrid } from '../src/sim/collision';
import { ZONES } from '../src/world/path';
import { collisionOf, Plan } from '../src/world/plan';

const DT = 1 / 120;

/** A straight tunnel, then a right-hand bend: the player can hide behind it. */
function scene(kind: EnemyKind, player: Vector3, position = new Vector3(0, 0, 30)) {
  const plan = new Plan();
  const path = plan.main(ZONES.maintenance);
  path.straight(60);
  path.bend(12, Math.PI / 2, 0);
  path.straight(40);
  const walls = new TriangleGrid(collisionOf(plan));
  const events: GameEvent[] = [];
  const target: Target = {
    team: 'player',
    position: player,
    velocity: Vector3.Zero(),
    radius: 0.7,
    health: 100,
    maxHealth: 100,
    armored: false,
    lockable: true,
    sinceHit: 0,
    onDamage: () => {},
  };
  const projectiles = new Projectiles(walls, events);
  const rng = mulberry32(4);
  const normal = kind === 'turret' ? new Vector3(0, 1, 0) : Vector3.Up();
  const enemy = new Enemy({ kind, position, normal }, rng);
  const world: EnemyWorld = {
    walls,
    nav: new NavGraph(plan),
    passable: () => true,
    player: target,
    enemies: [enemy],
    projectiles,
    events,
    rng,
    easy: false,
  };
  const run = (seconds: number, until: () => boolean = () => false) => {
    for (let t = 0; t < seconds && !until(); t += DT) {
      enemy.step(world, DT);
      projectiles.step([target], DT);
    }
  };
  return { enemy, target, world, events, run };
}

describe('gunner', () => {
  it('patrols without seeing the player around the corner', () => {
    const { enemy, run, events } = scene('gunner', new Vector3(45, 0, 72), new Vector3(0, 0, 10));
    run(6);
    expect(enemy.state).toBe('patrol');
    expect(events).toEqual([]);
    expect(enemy.position.z).not.toBe(10);
  });

  it('attacks on sight, keeps its distance and fires single shots', () => {
    const { enemy, target, events, run } = scene('gunner', new Vector3(0, 0, 55));
    run(3, () => enemy.state === 'attack');
    expect(enemy.state).toBe('attack');
    run(8);
    const shots = events.filter((e) => e.type === 'fire').length;
    expect(shots).toBeGreaterThan(3);
    expect(shots).toBeLessThan(8);
    expect(Vector3.Distance(enemy.position, target.position)).toBeGreaterThan(9);
  });

  it('searches where it last saw the player, then goes back to patrol', () => {
    const { enemy, target, run } = scene('gunner', new Vector3(0, 0, 55));
    run(3, () => enemy.state === 'attack');
    target.position.set(48, 0, 72);
    run(3, () => enemy.state === 'search');
    expect(enemy.state).toBe('search');
    target.position.set(500, 0, 0);
    run(12, () => enemy.state === 'patrol');
    expect(enemy.state).toBe('patrol');
  });

  it('retreats once when badly hurt', () => {
    const { enemy, target, run } = scene('gunner', new Vector3(0, 0, 48));
    run(3, () => enemy.state === 'attack');
    const before = Vector3.Distance(enemy.position, target.position);
    damage(enemy, enemy.maxHealth * 0.7, target.position);
    run(1);
    expect(enemy.state).toBe('retreat');
    run(2);
    expect(Vector3.Distance(enemy.position, target.position)).toBeGreaterThan(before);
    run(4, () => enemy.state !== 'retreat');
    run(3);
    expect(enemy.state).not.toBe('retreat');
  });

  it('hears shots through the tunnel and comes looking', () => {
    const { enemy, target, world, run } = scene(
      'gunner',
      new Vector3(14, 0, 72),
      new Vector3(0, 0, 53),
    );
    target.health = 0;
    enemy.hear(target.position, world);
    expect(enemy.state).toBe('search');
    run(6);
    expect(Vector3.Distance(enemy.position, target.position)).toBeLessThan(6);
  });
});

describe('chaser', () => {
  it('warns, rams for damage and then backs off', () => {
    const { enemy, target, events, run } = scene('chaser', new Vector3(0, 0, 50));
    run(8, () => target.health < 100);
    expect(target.health).toBe(100 - enemy.config.ram!.damage);
    expect(events.some((e) => e.type === 'windup')).toBe(true);
    expect(events.some((e) => e.type === 'fire')).toBe(false);
    run(0.1);
    expect(enemy.state).toBe('retreat');
  });

  it('misses a player who sidesteps after the warning', () => {
    const { enemy, target, run } = scene('chaser', new Vector3(-2.5, -2, 50));
    run(8, () => enemy.charge >= 0.99);
    run(0.1);
    target.position.set(2.8, 2, target.position.z);
    run(0.8);
    expect(target.health).toBe(100);
  });
});

describe('turret', () => {
  it('stays on its wall, fires bursts and folds into armour when hurt', () => {
    const { enemy, target, events, run } = scene(
      'turret',
      new Vector3(0, 1, 50),
      new Vector3(0, -3.5, 30),
    );
    const mount = enemy.position.clone();
    run(5);
    expect(enemy.position).toEqual(mount);
    const shots = events.filter((e) => e.type === 'fire').length;
    expect(shots).toBeGreaterThanOrEqual(enemy.config.burst);
    damage(enemy, enemy.maxHealth * 0.6, target.position);
    run(0.2);
    expect(enemy.state).toBe('retreat');
    expect(damage(enemy, 10, target.position)).toBe(0);
    run(enemy.config.retreatTime + 0.1);
    expect(enemy.armored).toBe(false);
  });
});
