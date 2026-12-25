import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { beforeEach, describe, expect, it } from 'vitest';
import { createInputState } from '../src/input/inputState';
import { BOSS, PLAYER } from '../src/sim/config';
import { Enemy } from '../src/sim/enemy';
import { Game } from '../src/sim/game';
import { damage } from '../src/sim/health';
import { at } from '../src/world/path';
import { buildStation } from '../src/world/station';

const DT = 1 / 120;
const options = { autoLevel: true, autoLevelStrength: 1.5 };
const level = buildStation();
let game: Game;
const input = createInputState();

const run = (seconds: number, until: () => boolean = () => false) => {
  for (let t = 0; t < seconds && !until(); t += DT) game.step(input, options, DT);
};
const goTo = (p: Vector3) => {
  game.ship.position.copyFrom(p);
  game.ship.velocity.setAll(0);
};
const toArena = () => {
  game.player.keys.add('red').add('blue');
  for (const kind of ['red', 'blue', 'boss'] as const) {
    const { ring } = game.doors.get(kind).spec;
    goTo(at(ring, 0, 0, -4));
    run(1);
  }
  goTo(at(level.arena.ring, 0, 0, 8));
  run(DT);
};

beforeEach(() => {
  game = new Game(level, 1);
  game.enemies.splice(0);
  Object.assign(input, createInputState());
});

describe('doors and keys', () => {
  it('stay shut without the key and open with it', () => {
    const door = game.doors.get('red');
    goTo(at(door.spec.ring, 0, 0, -5));
    input.moveX = door.spec.ring.forward.x;
    input.moveZ = door.spec.ring.forward.z;
    // Ship axes: turn the wish into the ship's frame by resetting its orientation.
    game.ship.orientation.set(0, 0, 0, 1);
    run(2);
    const depth = () =>
      Vector3.Dot(game.ship.position.subtract(door.position), door.spec.ring.forward);
    expect(depth()).toBeLessThan(0);
    expect(game.events.some((e) => e.type === 'locked')).toBe(true);
    game.player.keys.add('red');
    run(2);
    expect(depth()).toBeGreaterThan(0);
  });

  it('the red key moves the objective on', () => {
    goTo(level.pickups.find((p) => p.kind === 'keyRed')!.position);
    run(DT * 2);
    expect(game.stage).toBe('redDoor');
    expect(game.player.keys.has('red')).toBe(true);
  });
});

describe('boss', () => {
  it('goes through all phases by its weak points only', () => {
    toArena();
    expect(game.stage).toBe('boss');
    expect(game.doors.get('boss').solid.length).toBe(0);
    run(1);
    expect(game.doors.get('boss').solid.length).toBeGreaterThan(0);
    for (const phase of BOSS.phases) {
      game.player.health = game.player.maxHealth;
      expect(damage(game.boss, 50, Vector3.Zero())).toBe(0);
      for (const w of game.boss.weakPoints) {
        const open = (phase.weak as string[]).includes(w.id);
        expect(damage(w, 1e4, Vector3.Zero()) > 0).toBe(open);
      }
      run(0.1);
      expect(game.boss.state).toBe('stagger');
      run(3, () => game.boss.state !== 'stagger');
    }
    run(DT);
    expect(game.boss.state).toBe('dead');
    expect(game.stage).toBe('escape');
  });

  it('starts the current phase again after the player dies', () => {
    toArena();
    damage(game.boss.weakPoints[0]!, 50, Vector3.Zero());
    game.player.health = 0;
    run(3);
    expect(game.deaths).toBe(1);
    expect(game.stage).toBe('core');
    expect(game.boss.phaseHealth).toBe(1);
    expect(game.player.health).toBe(PLAYER.health);
    goTo(at(level.arena.ring, 0, 0, 8));
    run(DT);
    expect(game.stage).toBe('boss');
  });
});

describe('escape', () => {
  const start = () => {
    toArena();
    for (let i = 0; i < 3; i++) {
      for (const w of game.boss.weakPoints) damage(w, 1e4, Vector3.Zero());
      game.player.health = game.player.maxHealth;
      run(3);
    }
    expect(game.stage).toBe('escape');
  };

  it('is won at the exit', () => {
    start();
    goTo(level.exit.center.subtract(level.exit.forward.scale(5)));
    run(DT);
    expect(game.stage).toBe('done');
    expect(game.events.some((e) => e.type === 'complete')).toBe(true);
  });

  it('starts over when the time runs out', () => {
    start();
    expect(PLAYER.escapeSeconds).toBeGreaterThanOrEqual(30);
    expect(PLAYER.escapeSeconds).toBeLessThanOrEqual(45);
    run(PLAYER.escapeSeconds + 3, () => game.deaths > 0);
    expect(game.deaths).toBe(1);
    run(3);
    expect(game.stage).toBe('escape');
    expect(game.countdown).toBeGreaterThan(PLAYER.escapeSeconds - 2);
  });
});

it('ships push each other away instead of overlapping', () => {
  const { ring } = level.arena;
  goTo(at(ring, 0, 0, 10));
  const position = at(ring, 0.4, 0, 10.4);
  const e = new Enemy({ kind: 'gunner', position, normal: Vector3.Up() }, () => 0.5);
  game.enemies.push(e);
  run(1);
  const gap = Vector3.Distance(e.position, game.ship.position);
  expect(gap).toBeGreaterThan(e.radius + game.player.radius);
});

it('ten hunting enemies cost a small part of a frame', () => {
  const { ring } = level.arena;
  goTo(at(ring, 0, 0, 4));
  for (let i = 0; i < 10; i++) {
    const kind = i % 2 ? 'gunner' : 'chaser';
    const position = at(ring, (i - 4.5) * 3, 5, 30);
    game.enemies.push(new Enemy({ kind, position, normal: Vector3.Up() }, () => 0.5));
  }
  game.player.armored = true;
  run(2);
  const from = performance.now();
  run(5);
  const perStep = (performance.now() - from) / (5 / DT);
  expect(game.enemies.length).toBe(10);
  // Two steps per frame at 60 FPS leave 16 ms; a phone is several times slower than this.
  expect(perStep).toBeLessThan(0.6);
});
