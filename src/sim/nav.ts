import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { raycast, type Walls } from './collision';
import type { Plan } from '../world/plan';

export interface NavNode {
  id: number;
  position: Vector3;
  links: { to: number; /** Index of the door on this link, or -1. */ door: number }[];
}

const SPACING = 4;

/** Waypoints down the middle of every tunnel, joined where side tunnels leave. */
export class NavGraph {
  readonly nodes: NavNode[] = [];

  constructor(plan: Plan) {
    const nodeAt = new Map<object, number>();
    const link = (a: number, b: number, door = -1) => {
      this.nodes[a]!.links.push({ to: b, door });
      this.nodes[b]!.links.push({ to: a, door });
    };
    for (const { path } of plan.sections) {
      let last = -1;
      let lastS = -Infinity;
      let door = -1;
      path.rings.forEach((ring, i) => {
        const d = plan.doors.findIndex((spec) => spec.ring === ring);
        if (d >= 0) door = d;
        const end = i === path.rings.length - 1;
        // A door ring itself carries no node, so each door lies on exactly one link.
        if (d < 0 && (ring.s - lastS >= SPACING - 0.1 || end)) {
          const id = this.nodes.length;
          this.nodes.push({ id, position: ring.center.clone(), links: [] });
          if (last >= 0) link(last, id, door);
          door = -1;
          last = id;
          lastS = ring.s;
        }
        nodeAt.set(ring, last);
      });
    }
    for (const { path, opening } of plan.sections) {
      if (!opening) continue;
      const { room, z } = opening;
      const ring = room.path.rings.find((r, i) => i >= room.from && r.s >= room.ring.s + z - 1.1)!;
      link(nodeAt.get(ring)!, nodeAt.get(path.rings[0]!)!);
    }
  }

  nearest(p: Vector3): number {
    let best = 0;
    let bestD = Infinity;
    for (const n of this.nodes) {
      const d = Vector3.DistanceSquared(n.position, p);
      if (d < bestD) {
        bestD = d;
        best = n.id;
      }
    }
    return best;
  }

  /** Shortest route in links (they are about equally long), both ends included. */
  route(from: number, to: number, passable: (door: number) => boolean = () => true): number[] {
    if (from === to) return [to];
    // Search backwards, so the parent chain reads forwards.
    const parent = new Int32Array(this.nodes.length).fill(-1);
    parent[to] = to;
    const queue = [to];
    for (let head = 0; head < queue.length; head++) {
      const at = queue[head]!;
      for (const { to: next, door } of this.nodes[at]!.links) {
        if (parent[next] !== -1 || (door >= 0 && !passable(door))) continue;
        parent[next] = at;
        if (next === from) {
          const out = [from];
          for (let n = from; n !== to;) out.push((n = parent[n]!));
          return out;
        }
        queue.push(next);
      }
    }
    return [];
  }
}

/**
 * `dir` itself when the way ahead is free, else the closest direction around the
 * obstacle. For pillars and crates that stand between two waypoints.
 */
export function detour(walls: Walls, from: Vector3, dir: Vector3, reach = 4): Vector3 {
  if (raycast(walls, from, dir, reach) === null) return dir;
  const side = Vector3.Cross(Math.abs(dir.y) < 0.9 ? Vector3.Up() : Vector3.Right(), dir);
  side.normalize();
  const lift = Vector3.Cross(dir, side);
  for (const angle of [0.6, 1.1, 1.6]) {
    for (const axis of [side, side.scale(-1), lift, lift.scale(-1)]) {
      const d = dir.scale(Math.cos(angle)).addInPlace(axis.scale(Math.sin(angle)));
      if (raycast(walls, from, d, reach) === null) return d;
    }
  }
  return dir;
}
