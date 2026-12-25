import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/core/rng';
import { createInputState } from '../src/input/inputState';
import { closestPoint, raycast } from '../src/sim/collision';
import { createShip, stepShip } from '../src/sim/ship';
import { TUNING } from '../src/sim/tuning';
import { isHall } from '../src/world/path';
import { buildStation } from '../src/world/station';

const level = buildStation();
const { walls, nav } = level;

const clearance = (p: Vector3) => {
  const near = walls.query(p.x - 3, p.y - 3, p.z - 3, p.x + 3, p.y + 3, p.z + 3);
  return Math.min(3, ...near.map((t) => Vector3.Distance(p, closestPoint(p, t))));
};

describe('station level', () => {
  it('is deterministic', () => {
    expect(buildStation().walls.triangles).toEqual(walls.triangles);
  });

  it('is sealed: every ray from the path hits something', () => {
    const rng = mulberry32(99);
    for (const { path } of level.sections) {
      for (const ring of path.rings.slice(1, -1)) {
        const origin = ring.center.add(ring.forward.scale(0.3)).add(ring.right.scale(0.21));
        for (let i = 0; i < 12; i++) {
          const dir = new Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
          expect(raycast(walls, origin, dir, 200)).not.toBeNull();
        }
      }
    }
  });

  it('keeps sections apart, except where a side tunnel opens', () => {
    const size = (r: { halfW: number; halfH: number }) => Math.hypot(r.halfW, r.halfH);
    const parts = level.sections.flatMap(({ path, opening }, section) =>
      path.rings.map((ring, i) => ({ ring, i, section, opening })),
    );
    const clashes = new Set<string>();
    for (const a of parts) {
      for (const b of parts) {
        if (a.section > b.section || (a.section === b.section && b.ring.s - a.ring.s < 50))
          continue;
        // The first part of a side tunnel naturally touches its room.
        if (b.opening && b.ring.s < 12 && a.section !== b.section) continue;
        const d = Vector3.Distance(a.ring.center, b.ring.center);
        if (d < size(a.ring) + size(b.ring)) {
          clashes.add(`${a.ring.zone.name} / ${b.ring.zone.name}`);
        }
      }
    }
    expect([...clashes]).toEqual([]);
  });

  it('has a route to every enemy, pickup and the exit', () => {
    const start = nav.nearest(level.start.center);
    for (const p of [...level.enemies, ...level.pickups]) {
      expect(nav.route(start, nav.nearest(p.position)).length).toBeGreaterThan(0);
    }
    expect(nav.route(start, nav.nearest(level.exit.center)).length).toBeGreaterThan(50);
  });

  it('puts each door on exactly one link and needs both keys to reach the core', () => {
    level.doors.forEach((_, door) => {
      const ends = nav.nodes.flatMap((n) => n.links.filter((l) => l.door === door));
      expect(ends.length).toBe(2);
    });
    const from = nav.nearest(level.start.center);
    const to = nav.nearest(level.arena.ring.center);
    const without = (kind: string) => (d: number) => level.doors[d]!.kind !== kind;
    expect(nav.route(from, to, without('red'))).toEqual([]);
    expect(nav.route(from, to, without('blue'))).toEqual([]);
    for (const [key, door] of [
      ['keyRed', 'red'],
      ['keyBlue', 'blue'],
    ] as const) {
      const p = level.pickups.find((x) => x.kind === key)!;
      expect(nav.route(from, nav.nearest(p.position), without(door)).length).toBeGreaterThan(0);
    }
  });

  it('gives flying enemies and pickups room', () => {
    for (const e of level.enemies) {
      if (e.kind !== 'turret') expect(clearance(e.position)).toBeGreaterThan(1.1);
    }
    for (const p of level.pickups) expect(clearance(p.position)).toBeGreaterThan(0.7);
  });

  it('can be flown along every route without leaving the tunnel', () => {
    for (const { path } of level.sections) {
      const { rings } = path;
      const ship = createShip(rings[1]!.center);
      const input = createInputState();
      const options = { autoLevel: false, autoLevelStrength: 0 };
      let next = 2;
      for (let step = 0; step < 120 * 90 && next < rings.length - 1; step++) {
        const to = rings[next]!.center.subtract(ship.position);
        if (to.length() < 2.5) {
          next++;
          continue;
        }
        to.normalize().scaleInPlace(0.8);
        input.moveX = to.x;
        input.moveY = to.y;
        input.moveZ = to.z;
        stepShip(ship, input, options, walls, 1 / 120);
        if (step % 30 === 0) {
          expect(clearance(ship.position)).toBeGreaterThan(TUNING.shipRadius * 0.7);
        }
      }
      expect(next).toBe(rings.length - 1);
    }
  });

  it('keeps the ship inside when rammed into walls at speed', () => {
    const rng = mulberry32(5);
    for (const { path } of level.sections) {
      const ring = path.rings.find(isHall)!;
      const ship = createShip(ring.center.add(ring.forward.scale(6)));
      const input = createInputState();
      for (let step = 0; step < 120 * 15; step++) {
        if (step % 90 === 0) {
          input.moveX = rng() * 2 - 1;
          input.moveY = rng() * 2 - 1;
          input.moveZ = rng() * 2 - 1;
          input.yaw = rng() * 2 - 1;
          input.pitch = rng() * 2 - 1;
        }
        stepShip(ship, input, { autoLevel: true, autoLevelStrength: 2 }, walls, 1 / 120);
        if (step % 60 === 0) {
          expect(clearance(ship.position)).toBeGreaterThan(TUNING.shipRadius * 0.7);
          const near = level.rings.map((r) => Vector3.Distance(r.center, ship.position) - r.halfW);
          expect(Math.min(...near)).toBeLessThan(8);
        }
      }
    }
  });
});
