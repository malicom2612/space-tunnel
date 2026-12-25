import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TriangleGrid } from '../sim/collision';
import type { EnemyKind, PickupKind } from '../sim/config';
import { NavGraph } from '../sim/nav';
import { at, ZONES, type Path, type Ring, type Room } from './path';
import { collisionOf, Plan, type DoorSpec, type Opening, type Section, type Solid } from './plan';

export interface EnemySpawn {
  kind: EnemyKind;
  position: Vector3;
  /** Which way a wall turret points; unused by flyers. */
  normal: Vector3;
}

export interface PickupSpawn {
  kind: PickupKind;
  position: Vector3;
}

export interface Level {
  sections: Section[];
  openings: Opening[];
  /** Every ring of every section. */
  rings: Ring[];
  solids: Solid[];
  doors: DoorSpec[];
  walls: TriangleGrid;
  nav: NavGraph;
  start: Ring;
  enemies: EnemySpawn[];
  pickups: PickupSpawn[];
  arena: Room;
  exit: Ring;
}

const QUARTER = Math.PI / 2;

/**
 * Level 1. Start -> storage hall (red key in the foundry below) -> red door ->
 * reactor shaft -> hangar (blue key on the control deck above) -> blue door ->
 * security corridor -> core chamber (boss) -> escape route.
 */
export function buildStation(): Level {
  const plan = new Plan();
  const enemies: EnemySpawn[] = [];
  const pickups: PickupSpawn[] = [];

  /** Things inside a room, by offset from the centre of its first ring. */
  const enemy = (kind: EnemyKind, r: Ring, x: number, y: number, z: number) =>
    enemies.push({ kind, position: at(r, x, y, z), normal: r.up });
  const turret = (
    r: Ring,
    side: 'left' | 'right' | 'floor' | 'ceiling',
    off: number,
    z: number,
  ) => {
    const { halfW: w, halfH: h } = r;
    const place = {
      left: [at(r, -w, off, z), r.right],
      right: [at(r, w, off, z), r.right.scale(-1)],
      floor: [at(r, off, -h, z), r.up],
      ceiling: [at(r, off, h, z), r.up.scale(-1)],
    } as const;
    const [position, normal] = place[side];
    enemies.push({ kind: 'turret', position, normal });
  };
  const item = (kind: PickupKind, r: Ring, x: number, y: number, z: number) =>
    pickups.push({ kind, position: at(r, x, y, z) });
  const last = (p: Path) => p.rings[p.rings.length - 1]!;

  // --- Main line -----------------------------------------------------------
  const main = plan.main(ZONES.maintenance);
  const start = main.rings[0]!;
  main.straight(36);
  enemy('gunner', last(main), 0, 0, -4);
  main.zone = ZONES.coolant;
  main.bend(14, QUARTER, 0);
  main.straight(16);
  item('energy', last(main), 0, -1.5, -6);

  main.zone = ZONES.storage;
  const hall = main.room(12, 8, 32);
  main.narrow();
  main.straight(8);
  plan.door(main, 'red');
  main.straight(6);

  main.zone = ZONES.reactor;
  main.bend(11, 0, QUARTER);
  main.straight(20);
  turret(last(main), 'left', 0, 0);
  main.straight(20);
  turret(last(main), 'right', 0, -4);
  enemy('chaser', last(main), 0, 0, -2);
  main.bend(11, 0, -QUARTER);
  main.straight(6);
  item('health', last(main), 0, -1, 0);
  main.zone = ZONES.hangar;
  main.straight(8);
  const hangar = main.room(14, 9, 40);
  main.narrow();
  main.straight(6);
  plan.door(main, 'blue');
  main.straight(6);

  main.zone = ZONES.security;
  main.bend(14, -QUARTER, 0);
  main.straight(8);
  turret(last(main), 'left', 0, 0);
  main.straight(8);
  turret(last(main), 'right', 0, 0);
  enemy('gunner', last(main), 0, 0, 5);
  main.straight(8);
  turret(last(main), 'ceiling', 0, 0);
  main.bend(14, QUARTER, 0);
  main.straight(4);
  item('homing', last(main), -1.5, -1, 0);
  item('health', last(main), 1.5, -1, 0);
  item('energy', last(main), 0, 1, 0);
  main.straight(4);
  plan.door(main, 'boss');
  main.straight(4);

  main.zone = ZONES.core;
  const arena = main.room(20, 15, 48);
  main.narrow();
  main.zone = ZONES.escape;
  main.straight(6);
  plan.door(main, 'exit');
  main.straight(18);
  // Bulkheads that jut in from the walls; the middle always stays open.
  const baffle = (length: number, sides: number[]) => {
    sides.forEach((side) => {
      main.straight(length / (sides.length + 1));
      plan.solid({ ring: last(main) }, 'barrier', [side * 2.7, 0, 0], [1.3, 3.5, 0.25]);
    });
    main.straight(length / (sides.length + 1));
  };
  main.bend(12, 0, -QUARTER);
  main.straight(40);
  main.bend(12, 0, QUARTER);
  main.straight(20);
  main.bend(14, -QUARTER, 0);
  baffle(44, [1, -1, 1]);
  main.bend(14, -QUARTER, 0);
  baffle(44, [-1, 1, -1]);
  main.room(9, 6, 24);
  const exit = last(main);

  // --- Foundry: red key ------------------------------------------------------
  const foundry = plan.branch(hall, 1, 16, ZONES.foundry);
  foundry.straight(12);
  foundry.bend(10, 0, QUARTER);
  foundry.straight(14);
  enemy('gunner', last(foundry), 0, 0, 0);
  foundry.bend(10, 0, -QUARTER);
  foundry.straight(8);
  item('scatter', last(foundry), 0, -1.5, -3);
  const forge = foundry.room(10, 7, 26);
  item('keyRed', forge.ring, 0, 0, 22);

  // --- Supply locker (optional) ----------------------------------------------
  const locker = plan.branch(hall, -1, 16, ZONES.locker);
  locker.straight(16);
  locker.bend(10, QUARTER, 0);
  locker.straight(8);
  turret(last(locker), 'ceiling', 0, -2);
  const store = locker.room(7, 6, 14);
  enemy('gunner', store.ring, 0, 0, 9);
  item('homing', store.ring, -3, -2, 10);
  item('rockets', store.ring, 0, -2, 10);
  item('health', store.ring, 3, -2, 10);

  // --- Control deck: blue key ------------------------------------------------
  const lift = plan.branch(hangar, -1, 20, ZONES.deck);
  lift.straight(12);
  lift.bend(10, 0, -QUARTER);
  lift.straight(22);
  turret(last(lift), 'left', 0, -4);
  enemy('chaser', last(lift), 0, 0, 0);
  lift.bend(10, 0, QUARTER);
  lift.straight(8);
  item('energy', last(lift), 0, -1.5, 0);
  lift.bend(12, -QUARTER, 0);
  lift.straight(10);
  const deck = lift.room(11, 8, 28);
  item('keyBlue', deck.ring, 0, 0, 24);

  // --- Fuel store (optional) ---------------------------------------------------
  const fuel = plan.branch(hangar, 1, 20, ZONES.locker);
  fuel.straight(18);
  const tank = fuel.room(8, 6, 14);
  enemy('chaser', tank.ring, -2, 0, 8);
  enemy('chaser', tank.ring, 2, 1, 9);
  item('rockets', tank.ring, -3, -2, 10);
  item('scatter', tank.ring, 0, -2, 10);
  item('energy', tank.ring, 3, -2, 10);

  // --- Room contents -----------------------------------------------------------
  plan.solid(hall, 'pillar', [-6, 0, 7], [1.3, 8, 1.3]);
  plan.solid(hall, 'pillar', [6, 0, 25], [1.3, 8, 1.3]);
  plan.solid(hall, 'crate', [8.5, -6.4, 6], [1.6, 1.6, 2.4]);
  plan.solid(hall, 'crate', [8.5, -3.8, 5.6], [1, 1, 1.4]);
  plan.solid(hall, 'crate', [-8.6, -6.6, 26], [1.8, 1.4, 1.8]);
  enemy('gunner', hall.ring, -3, 3, 26);
  enemy('gunner', hall.ring, 5, -2, 17);
  enemy('chaser', hall.ring, 0, 5, 28);
  item('rockets', hall.ring, 8.5, -1.5, 5.6);
  item('health', hall.ring, -8.6, -4, 26);

  plan.solid(forge, 'pillar', [-5, 0, 9], [1.2, 7, 1.2]);
  plan.solid(forge, 'pillar', [5, 0, 15], [1.2, 7, 1.2]);
  plan.solid(forge, 'crate', [-7, -5.6, 21], [1.6, 1.4, 1.6]);
  turret(forge.ring, 'ceiling', 0, 18);
  turret(forge.ring, 'right', 1, 7);
  enemy('gunner', forge.ring, -3, 1, 18);
  enemy('gunner', forge.ring, 4, -2, 20);
  enemy('chaser', forge.ring, 0, 3, 12);
  item('health', forge.ring, -7, -3.2, 21);

  plan.solid(hangar, 'pillar', [-7, 0, 9], [1.5, 9, 1.5]);
  plan.solid(hangar, 'pillar', [7, 0, 31], [1.5, 9, 1.5]);
  plan.solid(hangar, 'barrier', [-8, -4.5, 31], [6, 4.5, 0.1]);
  plan.solid(hangar, 'crate', [10.5, -7.4, 8], [1.6, 1.6, 2.4]);
  plan.solid(hangar, 'crate', [10.3, -4.7, 7.6], [1.1, 1.1, 1.5]);
  plan.solid(hangar, 'crate', [-10.5, -7.4, 36], [1.8, 1.6, 1.8]);
  for (const z of [7, 33]) plan.solid(hangar, 'beam', [0, 7.9, z], [14, 0.4, 0.4]);
  enemy('gunner', hangar.ring, -6, 3, 24);
  enemy('gunner', hangar.ring, 7, 1, 20);
  enemy('gunner', hangar.ring, 0, -4, 35);
  enemy('chaser', hangar.ring, 4, 5, 34);
  enemy('chaser', hangar.ring, -4, 5, 36);
  turret(hangar.ring, 'ceiling', 5, 20);
  item('health', hangar.ring, -8, -5, 34);
  item('homing', hangar.ring, 10.3, -2.5, 7.6);

  plan.solid(deck, 'pillar', [-6, 0, 14], [1.2, 8, 1.2]);
  plan.solid(deck, 'pillar', [6, 0, 14], [1.2, 8, 1.2]);
  plan.solid(deck, 'crate', [8, -6.6, 24], [1.6, 1.4, 1.6]);
  turret(deck.ring, 'left', 2, 22);
  turret(deck.ring, 'right', 2, 22);
  enemy('gunner', deck.ring, 0, 3, 20);
  enemy('gunner', deck.ring, -4, -3, 22);
  enemy('chaser', deck.ring, 4, 0, 24);
  item('health', deck.ring, 8, -4, 24);
  item('homing', deck.ring, -8, -5, 24);

  for (const x of [-12, 12]) {
    for (const z of [10, 38]) plan.solid(arena, 'pillar', [x, 0, z], [1.6, 15, 1.6]);
  }
  item('energy', arena.ring, -16, -11, 24);
  item('energy', arena.ring, 16, -11, 24);
  item('health', arena.ring, 0, 12, 44);
  item('health', arena.ring, 0, -12, 4);
  item('homing', arena.ring, 0, -12, 44);
  item('rockets', arena.ring, 16, 11, 24);
  item('scatter', arena.ring, -16, 11, 24);

  return {
    sections: plan.sections,
    openings: plan.sections.flatMap((s) => (s.opening ? [s.opening] : [])),
    rings: plan.sections.flatMap((s) => s.path.rings),
    solids: plan.solids,
    doors: plan.doors,
    walls: new TriangleGrid(collisionOf(plan)),
    nav: new NavGraph(plan),
    start,
    enemies,
    pickups,
    arena,
    exit,
  };
}
