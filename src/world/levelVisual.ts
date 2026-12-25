import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { LAYER, TILE } from '../render/surfaces';
import {
  at,
  CHAMFER,
  isHall,
  isStep,
  outline,
  outline2d,
  type Path,
  type Rgb,
  type Ring,
  type Zone,
} from './path';
import { isOpen, openingRims, type DoorKind, type Opening, type Solid } from './plan';
import type { Level } from './station';

/** Lit, textured triangles. */
export class SurfaceMesh {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly tangents: number[] = [];
  /** u, v, texture layer. */
  readonly uvl: number[] = [];
  readonly indices: number[] = [];
  readonly zones: Zone[] = [];
  /** Hand-placed shading for corners the light bake cannot see. */
  readonly occlusion: number[] = [];
  /** Filled by `bake`: light colour and main light direction. */
  light: Float32Array = new Float32Array();
  direction: Float32Array = new Float32Array();

  get count(): number {
    return this.zones.length;
  }

  vertex(
    p: Vector3,
    n: Vector3,
    t: Vector3,
    u: number,
    v: number,
    layer: number,
    zone: Zone,
    occlusion = 1,
  ): number {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.tangents.push(t.x, t.y, t.z);
    this.uvl.push(u, v, layer);
    this.zones.push(zone);
    this.occlusion.push(occlusion);
    return this.zones.length - 1;
  }

  /** Two triangles between two pairs of vertices. */
  quad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, a, c, d);
  }

  /** Flat rectangle around `center`, split into cells so baked light has detail. */
  panel(
    center: Vector3,
    normal: Vector3,
    tangent: Vector3,
    halfU: number,
    halfV: number,
    layer: number,
    zone: Zone,
    occlusion: (u: number, v: number) => number = () => 1,
  ): void {
    const side = Vector3.Cross(normal, tangent);
    const nu = Math.max(1, Math.ceil((halfU * 2) / 1.5));
    const nv = Math.max(1, Math.ceil((halfV * 2) / 1.5));
    const first = this.count;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const u = ((i / nu) * 2 - 1) * halfU;
        const v = ((j / nv) * 2 - 1) * halfV;
        const p = center.add(tangent.scale(u)).addInPlace(side.scale(v));
        this.vertex(p, normal, tangent, u / TILE, v / TILE, layer, zone, occlusion(u, v));
      }
    }
    const w = nu + 1;
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const k = first + j * w + i;
        this.quad(k, k + 1, k + w + 1, k + w);
      }
    }
  }
}

/** Self-lit triangles. `along` is the distance down the path, for travelling pulses. */
export class GlowMesh {
  readonly positions: number[] = [];
  /** RGB plus fade (halos) or 1. */
  readonly colors: number[] = [];
  readonly along: number[] = [];

  quad(p: readonly Vector3[], color: Rgb, along: readonly number[], fade = [1, 1, 1, 1]): void {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const v = p[i]!;
      this.positions.push(v.x, v.y, v.z);
      this.colors.push(...color, fade[i]!);
      this.along.push(along[i]!);
    }
  }
}

export interface PointLight {
  position: Vector3;
  color: Rgb;
  /** Section it hangs in; walls between sections block it. */
  section: number;
}

export interface Fan {
  center: Vector3;
  axis: Vector3;
  up: Vector3;
  radius: number;
}

/** One stretch of the level, drawn (or skipped) as a whole. */
export interface Chunk {
  section: number;
  surface: SurfaceMesh;
  neon: GlowMesh;
  halo: GlowMesh;
  /** Holes that show the space outside. */
  windows: GlowMesh;
}

export interface LevelVisual {
  chunks: Chunk[];
  lights: PointLight[];
  fans: Fan[];
}

export const DOOR_COLORS: Record<DoorKind, Rgb> = {
  red: [1, 0.03, 0.03],
  blue: [0.05, 0.22, 1],
  boss: [1, 0.32, 0.04],
  exit: [0.1, 1, 0.5],
};

const CYAN: Rgb = [0.05, 0.75, 1];
const ORANGE: Rgb = [1, 0.3, 0.02];
const scale = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

/** Side i joins outline points i and i+1; 0 is the floor, 4 the ceiling. */
const SIDE_LAYERS = [
  LAYER.floor,
  LAYER.metal,
  LAYER.wall,
  LAYER.metal,
  LAYER.ceiling,
  LAYER.metal,
  LAYER.wall,
  LAYER.metal,
];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Shading near an inside corner, by distance to it. */
const cornerShade = (d: number) => 0.45 + 0.55 * smooth(0, 1.5, d);

export class LevelBuilder {
  readonly chunks: Chunk[] = [];
  readonly lights: PointLight[] = [];
  readonly fans: Fan[] = [];
  /** Where the building methods write to. */
  private out!: Chunk;

  constructor(private readonly openings: readonly Opening[]) {}

  begin(section: number): void {
    this.out = {
      section,
      surface: new SurfaceMesh(),
      neon: new GlowMesh(),
      halo: new GlowMesh(),
      windows: new GlowMesh(),
    };
    this.chunks.push(this.out);
  }

  private light(position: Vector3, color: Rgb): void {
    this.lights.push({ position, color, section: this.out.section });
  }

  /** Walls between rings `from` and `to` of a path. */
  tunnel(path: Path, from: number, to: number): void {
    const { surface } = this.out;
    const { rings } = path;
    for (let k = from; k < to; k++) {
      const a = rings[k]!;
      const b = rings[k + 1]!;
      if (isStep(a, b)) {
        this.stepWall(a, b);
        continue;
      }
      const pa = outline2d(a);
      const pb = outline2d(b);
      for (let i = 0; i < 8; i++) {
        if (i === 2 && isOpen(this.openings, path, k, 1)) continue;
        if (i === 6 && isOpen(this.openings, path, k, -1)) continue;
        const j = (i + 1) % 8;
        const rows = [a, b].map((ring, r) => {
          const [x0, y0] = (r ? pb : pa)[i]!;
          const [x1, y1] = (r ? pb : pa)[j]!;
          const width = Math.hypot(x1 - x0, y1 - y0);
          const n = Math.ceil(width / 1.2);
          const normal = ring.right
            .scale(-(y1 - y0) / width)
            .addInPlace(ring.up.scale((x1 - x0) / width));
          return Array.from({ length: n + 1 }, (_, q) => {
            const t = q / n;
            const d = (t - 0.5) * width;
            const p = at(ring, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
            const ao = i % 2 ? 0.8 : cornerShade(width / 2 - Math.abs(d));
            const v = d / TILE;
            return surface.vertex(
              p,
              normal,
              ring.forward,
              ring.s / TILE,
              v,
              SIDE_LAYERS[i]!,
              a.zone,
              ao,
            );
          });
        });
        for (let q = 0; q + 1 < rows[0]!.length; q++) {
          surface.quad(rows[0]![q]!, rows[1]![q]!, rows[1]![q + 1]!, rows[0]![q + 1]!);
        }
      }
      this.guideLines(a, b);
    }
  }

  /** The flat ring-shaped wall where the cross-section changes size. */
  private stepWall(a: Ring, b: Ring): void {
    const { surface } = this.out;
    const opening = b.halfW > a.halfW;
    const normal = a.forward.scale(opening ? 1 : -1);
    const tangent = opening ? a.right.scale(-1) : a.right;
    const zone = opening ? b.zone : a.zone;
    const inner = outline2d(opening ? a : b);
    const outer = outline2d(opening ? b : a);
    const radial = 6;
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const across = 8;
      const first = surface.count;
      for (let r = 0; r <= radial; r++) {
        for (let q = 0; q <= across; q++) {
          const mix = (p: readonly [number, number][], k: 0 | 1) =>
            p[i]![k] + (p[j]![k] - p[i]![k]) * (q / across);
          const x = mix(inner, 0) + (mix(outer, 0) - mix(inner, 0)) * (r / radial);
          const y = mix(inner, 1) + (mix(outer, 1) - mix(inner, 1)) * (r / radial);
          surface.vertex(
            at(a, x, y),
            normal,
            tangent,
            (opening ? -x : x) / TILE,
            y / TILE,
            LAYER.wall,
            zone,
            cornerShade((1 - r / radial) * 5),
          );
        }
      }
      for (let r = 0; r < radial; r++) {
        for (let q = 0; q < across; q++) {
          const k = first + r * (across + 1) + q;
          surface.quad(k, k + 1, k + across + 2, k + across + 1);
        }
      }
    }
  }

  /** The side wall of a room around the mouth of a side tunnel. */
  openingWall(o: Opening): void {
    const { surface } = this.out;
    const { inner, outer, normal } = openingRims(o);
    const { ring } = o.room;
    const across = 6;
    const radial = 6;
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const first = surface.count;
      for (let r = 0; r <= radial; r++) {
        for (let q = 0; q <= across; q++) {
          const p = Vector3.Lerp(
            Vector3.Lerp(inner[i]!, inner[j]!, q / across),
            Vector3.Lerp(outer[i]!, outer[j]!, q / across),
            r / radial,
          );
          const local = p.subtract(ring.center);
          surface.vertex(
            p,
            normal,
            ring.forward,
            (ring.s + Vector3.Dot(local, ring.forward)) / TILE,
            Vector3.Dot(local, ring.up) / TILE,
            LAYER.wall,
            ring.zone,
            cornerShade((1 - r / radial) * 5),
          );
        }
      }
      for (let r = 0; r < radial; r++) {
        for (let q = 0; q < across; q++) {
          const k = first + r * (across + 1) + q;
          surface.quad(k, k + 1, k + across + 2, k + across + 1);
        }
      }
    }
  }

  cap(ring: Ring, atStart: boolean): void {
    const { surface } = this.out;
    const normal = ring.forward.scale(atStart ? 1 : -1);
    const tangent = ring.right.scale(atStart ? -1 : 1);
    const center = surface.vertex(ring.center, normal, tangent, 0, 0, LAYER.machine, ring.zone);
    const rim = outline2d(ring).map(([x, y]) =>
      surface.vertex(
        at(ring, x, y),
        normal,
        tangent,
        (atStart ? -x : x) / TILE,
        y / TILE,
        LAYER.machine,
        ring.zone,
        0.4,
      ),
    );
    for (let i = 0; i < 8; i++) surface.indices.push(center, rim[i]!, rim[(i + 1) % 8]!);
  }

  /** Cyan = floor, orange = ceiling: the two cues for "which way is up". */
  private guideLines(a: Ring, b: Ring): void {
    const line = (y: number, color: Rgb) => {
      const edge = (r: Ring, x: number) => at(r, x, y * (r.halfH - 0.05));
      this.out.neon.quad([edge(a, -0.07), edge(b, -0.07), edge(b, 0.07), edge(a, 0.07)], color, [
        a.s,
        b.s,
        b.s,
        a.s,
      ]);
    };
    line(-1, scale(CYAN, 1.5));
    line(1, scale(ORANGE, 1.5));
  }

  /**
   * A metal frame around the tunnel. Its two bevelled edges are neon, so it reads
   * as a light from both directions.
   */
  frame(ring: Ring, options: { width: number; depth: number; layer: number; glow: number }): void {
    const { surface, neon, halo } = this.out;
    const { width, depth, layer, glow } = options;
    const bevel = 0.13;
    const shift = (points: Vector3[], z: number) => points.map((p) => p.add(ring.forward.scale(z)));
    const base = outline(ring);
    const side = outline(ring, depth - bevel);
    const top = outline(ring, depth);
    const glowRim = outline(ring, depth + 1.1);
    const color = scale(ring.zone.accent, glow);
    // Big rooms have far more metres of neon; keep them from drowning in one colour.
    const spill = isHall(ring) ? 0.45 : 1;
    const strip = (from: Vector3[], to: Vector3[], normalOf: (i: number) => Vector3) => {
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        const tangent = from[j]!.subtract(from[i]!);
        const length = tangent.length();
        tangent.scaleInPlace(1 / length);
        const normal = normalOf(i);
        const n = Math.max(1, Math.ceil(length / 1.5));
        const v1 = Vector3.Distance(from[i]!, to[i]!) / TILE;
        const ids: number[] = [];
        for (let q = 0; q <= n; q++) {
          const u = ((q / n) * length) / TILE;
          const p = Vector3.Lerp(from[i]!, from[j]!, q / n);
          const o = Vector3.Lerp(to[i]!, to[j]!, q / n);
          ids.push(surface.vertex(p, normal, tangent, u, 0, layer, ring.zone, 0.9));
          ids.push(surface.vertex(o, normal, tangent, u, v1, layer, ring.zone, 0.9));
        }
        for (let q = 0; q < n; q++) {
          surface.quad(ids[q * 2]!, ids[q * 2 + 1]!, ids[q * 2 + 3]!, ids[q * 2 + 2]!);
        }
      }
    };
    const inward = (i: number) => {
      const mid = base[i]!.add(base[(i + 1) % 8]!).scaleInPlace(0.5);
      const edge = base[(i + 1) % 8]!.subtract(base[i]!).normalize();
      const n = Vector3.Cross(ring.forward, edge);
      return Vector3.Dot(n, ring.center.subtract(mid)) > 0 ? n : n.scaleInPlace(-1);
    };
    const half = width / 2;
    for (const z of [-half, half]) {
      const dir = Math.sign(z);
      strip(shift(base, z), shift(side, z), () => ring.forward.scale(dir));
      const outerEdge = shift(side, z);
      const innerEdge = shift(top, z - dir * bevel);
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        const s = Array<number>(4).fill(ring.s);
        neon.quad([outerEdge[i]!, outerEdge[j]!, innerEdge[j]!, innerEdge[i]!], color, s);
      }
    }
    strip(shift(top, -half + bevel), shift(top, half - bevel), inward);

    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      // Soft glow in the plane of the frame, fading toward the tunnel centre and the wall.
      const s = Array<number>(4).fill(ring.s);
      halo.quad([side[i]!, side[j]!, glowRim[j]!, glowRim[i]!], ring.zone.accent, s, [1, 1, 0, 0]);
      const length = Vector3.Distance(top[i]!, top[j]!);
      const n = Math.max(1, Math.round(length / 2.6));
      for (let q = 0; q < n; q++) {
        const p = Vector3.Lerp(top[i]!, top[j]!, (q + 0.5) / n).addInPlace(inward(i).scale(0.25));
        this.light(p, scale(ring.zone.accent, (spill * glow * length) / n / 4.2));
      }
    }
  }

  /** Work lamps on both upper corners: neutral light that shows the metal. */
  lamps(ring: Ring): void {
    const { surface, neon } = this.out;
    const p = outline2d(ring);
    for (const i of [3, 5]) {
      const [x0, y0] = p[i]!;
      const [x1, y1] = p[i + 1]!;
      const edge = at(ring, x1, y1)
        .subtract(at(ring, x0, y0))
        .normalize();
      const normal = Vector3.Cross(ring.forward, edge).scaleInPlace(-1);
      if (Vector3.Dot(normal, ring.up) > 0) normal.scaleInPlace(-1);
      const mid = at(ring, (x0 + x1) / 2, (y0 + y1) / 2);
      const face = mid.add(normal.scale(0.12));
      surface.panel(
        mid.add(normal.scale(0.1)),
        normal,
        ring.forward,
        0.95,
        0.32,
        LAYER.metal,
        ring.zone,
      );
      const u = ring.forward.scale(0.75);
      const v = edge.scale(0.13);
      const s = Array<number>(4).fill(ring.s);
      neon.quad(
        [
          face.subtract(u).subtract(v),
          face.add(u).subtract(v),
          face.add(u).add(v),
          face.subtract(u).add(v),
        ],
        scale(ring.zone.lamp, 1.6),
        s,
      );
      // Halls are lit from farther away, so their lamps are stronger.
      const power = 2.2 * Math.max(1, ring.halfW / 5) ** 1.3;
      this.light(mid.add(normal.scale(0.7)), scale(ring.zone.lamp, power));
    }
  }

  /** A round pipe that follows the tunnel at a fixed place in its cross-section. */
  pipe(
    rings: readonly Ring[],
    place: (r: Ring) => [x: number, y: number],
    radius: number,
    layer: number,
  ): void {
    const { surface } = this.out;
    const n = 8;
    let last: number[] | null = null;
    for (const ring of rings) {
      const [x, y] = place(ring);
      const ids = Array.from({ length: n + 1 }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        const normal = ring.right.scale(Math.cos(a)).addInPlace(ring.up.scale(Math.sin(a)));
        const p = at(ring, x, y).addInPlace(normal.scale(radius));
        const v = (a * radius) / TILE;
        return surface.vertex(p, normal, ring.forward, ring.s / TILE, v, layer, ring.zone, 0.9);
      });
      if (last) {
        for (let i = 0; i < n; i++) surface.quad(last[i]!, ids[i]!, ids[i + 1]!, last[i + 1]!);
      }
      last = ids;
    }
  }

  /** A glowing line along a side wall. */
  conduit(rings: readonly Ring[], side: number, y: number, half: number, glow: number): void {
    for (let k = 0; k + 1 < rings.length; k++) {
      const a = rings[k]!;
      const b = rings[k + 1]!;
      const p = (r: Ring, dy: number) => at(r, side * (r.halfW - 0.05), y + dy);
      this.out.neon.quad(
        [p(a, -half), p(b, -half), p(b, half), p(a, half)],
        scale(a.zone.accent, glow),
        [a.s, b.s, b.s, a.s],
      );
    }
  }

  /** Framed window in a side wall, centred `z` ahead of `ring`. */
  window(ring: Ring, side: number, z: number, y: number, halfU: number, halfV: number): void {
    const { surface, windows } = this.out;
    const normal = ring.right.scale(-side);
    const center = at(ring, side * (ring.halfW - 0.04), y, z);
    const u = ring.forward.scale(halfU);
    const v = ring.up.scale(halfV);
    windows.quad(
      [
        center.subtract(u).subtract(v),
        center.add(u).subtract(v),
        center.add(u).add(v),
        center.subtract(u).add(v),
      ],
      [1, 1, 1],
      [0, 0, 0, 0],
    );
    const rim = 0.22;
    const lift = normal.scale(0.12);
    const bar = (offset: Vector3, hu: number, hv: number) => {
      const c = center.add(offset);
      surface.panel(c.add(lift), normal, ring.forward, hu, hv, LAYER.metal, ring.zone);
      // Inner and outer edges, so the frame has thickness.
      const across = hu > hv ? ring.up : ring.forward;
      const along = hu > hv ? ring.forward : ring.up;
      for (const s of [-1, 1]) {
        const mid = c.add(across.scale(s * Math.min(hu, hv))).addInPlace(lift.scale(0.5));
        surface.panel(mid, across.scale(s), along, Math.max(hu, hv), 0.06, LAYER.metal, ring.zone);
      }
    };
    for (const s of [-1, 1]) {
      bar(ring.up.scale(s * (halfV + rim / 2)), halfU + rim, rim);
      bar(ring.forward.scale(s * (halfU + rim / 2)), rim, halfV);
    }
    const mullions = Math.max(0, Math.round(halfU / 2) - 1);
    for (let i = 1; i <= mullions; i++) {
      bar(ring.forward.scale(((i / (mullions + 1)) * 2 - 1) * halfU), 0.07, halfV);
    }
    const n = Math.max(1, Math.round(halfU / 1.5));
    for (let i = 0; i < n; i++) {
      const p = center.add(u.scale(((i + 0.5) / n) * 2 - 1)).addInPlace(normal.scale(0.5));
      this.light(p, scale([0.45, 0.65, 1], (0.5 * halfU * halfV) / n));
    }
  }

  /** Landing pad markings on the floor. */
  pad(ring: Ring, z: number, radius: number): void {
    const { neon } = this.out;
    const y = -ring.halfH + 0.05;
    const color = scale(ring.zone.accent, 1.1);
    const point = (a: number, r: number) => at(ring, Math.cos(a) * r, y, z + Math.sin(a) * r);
    const n = 32;
    for (let i = 0; i < n; i++) {
      // Four gaps, one per quarter.
      if (i % 8 === 0) continue;
      const a = (i / n) * Math.PI * 2;
      const b = ((i + 1) / n) * Math.PI * 2;
      const corners = [
        point(a, radius),
        point(b, radius),
        point(b, radius - 0.16),
        point(a, radius - 0.16),
      ];
      neon.quad(corners, color, [ring.s, ring.s, ring.s, ring.s]);
      if (i % 4 === 2) {
        const position = point(a, radius).add(ring.up.scale(0.4));
        this.light(position, scale(ring.zone.accent, 0.7));
      }
    }
  }

  /** Ventilator set into an end wall. The blades are drawn separately, because they turn. */
  fan(ring: Ring, atStart: boolean): void {
    const { neon } = this.out;
    const axis = ring.forward.scale(atStart ? 1 : -1);
    const radius = 2.3;
    const face = ring.center.add(axis.scale(0.1));
    this.fans.push({ center: ring.center.add(axis.scale(0.25)), axis, up: ring.up, radius });
    const point = (a: number, r: number) =>
      face.add(ring.right.scale(Math.cos(a) * r)).addInPlace(ring.up.scale(Math.sin(a) * r));
    const n = 28;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const b = ((i + 1) / n) * Math.PI * 2;
      const s = Array<number>(4).fill(ring.s);
      // A black shaft behind the blades, with a thin light around it.
      neon.quad(
        [point(a, 0), point(b, 0), point(b, radius), point(a, radius)],
        [0.004, 0.006, 0.009],
        s,
      );
      neon.quad(
        [point(a, radius), point(b, radius), point(b, radius + 0.1), point(a, radius + 0.1)],
        scale(ring.zone.accent, 1.3),
        s,
      );
      if (i % 4 === 0) {
        const position = point(a, radius + 0.2).add(axis.scale(0.4));
        this.light(position, scale(ring.zone.accent, 0.8));
      }
    }
  }

  chevron(ring: Ring): void {
    const p = (x: number, z: number) => at(ring, x, -ring.halfH + 0.06, z);
    const color = scale(ring.zone.accent, 0.7);
    for (const side of [-1, 1]) {
      const corners = [
        p(side * 0.25, 0.9),
        p(side * 1.2, 0),
        p(side * 1.2, -0.4),
        p(side * 0.25, 0.5),
      ];
      this.out.neon.quad(corners, color, Array<number>(4).fill(ring.s));
    }
  }

  /** Floodlights under a gantry beam. */
  private beamLamps(s: Solid, zone: Zone): void {
    const [right, up, forward] = s.axes;
    for (const x of [-0.65, -0.22, 0.22, 0.65].map((k) => k * s.half[0])) {
      const c = s.center.add(right.scale(x)).addInPlace(up.scale(-s.half[1] - 0.03));
      const u = right.scale(0.9);
      const v = forward.scale(0.2);
      this.out.neon.quad(
        [c.subtract(u).subtract(v), c.add(u).subtract(v), c.add(u).add(v), c.subtract(u).add(v)],
        scale(zone.lamp, 1.8),
        [0, 0, 0, 0],
      );
      this.light(c.add(up.scale(-0.6)), scale(zone.lamp, 7));
    }
  }

  solid(s: Solid): void {
    const { zone } = s;
    const { surface, neon } = this.out;
    const layer = {
      pillar: LAYER.machine,
      barrier: LAYER.hazard,
      crate: LAYER.wall,
      beam: LAYER.metal,
    }[s.kind];
    for (let k = 0; k < 3; k++) {
      for (const sign of [-1, 1]) {
        // Tangent = the horizontal axis of the face, so stripes and slats run level.
        const tk = k === 0 ? 2 : 0;
        const vk = 3 - k - tk;
        const normal = s.axes[k]!.scale(sign);
        const upright = s.kind === 'pillar' || s.kind === 'crate' || s.kind === 'barrier';
        surface.panel(
          s.center.add(normal.scale(s.half[k]!)),
          normal,
          s.axes[tk]!,
          s.half[tk]!,
          s.half[vk]!,
          layer,
          zone,
          (_u, v) => (upright && vk === 1 ? cornerShade(s.half[1] - Math.abs(v)) : 1),
        );
        if (s.kind === 'beam' && k === 1 && sign < 0) this.beamLamps(s, zone);
        if (s.kind === 'pillar' && k !== 1) {
          const face = s.center.add(normal.scale(s.half[k]! + 0.03));
          const u = s.axes[tk]!.scale(0.07);
          const v = s.axes[1].scale(s.half[1]);
          neon.quad(
            [
              face.subtract(u).subtract(v),
              face.add(u).subtract(v),
              face.add(u).add(v),
              face.subtract(u).add(v),
            ],
            scale(zone.accent, 1.6),
            [0, 0, 18, 18],
          );
          for (const y of [-6, -2, 2, 6]) {
            const p = face.add(s.axes[1].scale((y / 8) * s.half[1]));
            this.light(p.addInPlace(normal.scale(0.4)), scale(zone.accent, 1.1));
          }
        }
      }
    }
  }
}

/** Does the segment p→q pass through the box? */
function blocked(s: Solid, p: Vector3, q: Vector3): boolean {
  let lo = 0.02;
  let hi = 0.98;
  for (let k = 0; k < 3; k++) {
    const axis = s.axes[k]!;
    const o =
      (p.x - s.center.x) * axis.x + (p.y - s.center.y) * axis.y + (p.z - s.center.z) * axis.z;
    const d = (q.x - p.x) * axis.x + (q.y - p.y) * axis.y + (q.z - p.z) * axis.z;
    const h = s.half[k]! - 0.02;
    if (Math.abs(d) < 1e-6) {
      if (Math.abs(o) > h) return false;
      continue;
    }
    const t0 = (-h - o) / d;
    const t1 = (h - o) / d;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
    if (lo > hi) return false;
  }
  return true;
}

const REACH = 16;

/** Lights by grid cell, so each vertex only looks at the ones around it. */
class LightGrid {
  private readonly cells = new Map<string, PointLight[]>();

  constructor(lights: readonly PointLight[]) {
    const c = (v: number) => Math.floor(v / REACH);
    for (const light of lights) {
      const { x, y, z } = light.position;
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          for (let k = -1; k <= 1; k++) {
            const key = `${c(x) + i},${c(y) + j},${c(z) + k}`;
            const cell = this.cells.get(key);
            if (cell) cell.push(light);
            else this.cells.set(key, [light]);
          }
        }
      }
    }
  }

  near(p: Vector3): readonly PointLight[] {
    const c = (v: number) => Math.floor(v / REACH);
    return this.cells.get(`${c(p.x)},${c(p.y)},${c(p.z)}`) ?? [];
  }
}

/** Light every vertex once, with shadows from the solids. */
export function bake(
  mesh: SurfaceMesh,
  lights: { near(p: Vector3): readonly PointLight[] },
  solids: readonly Solid[],
): void {
  const reach2 = REACH * REACH;
  mesh.light = new Float32Array(mesh.count * 3);
  mesh.direction = new Float32Array(mesh.count * 3);
  const p = new Vector3();
  const reachOf = solids.map((s) => Math.hypot(...s.half) + REACH);
  for (let i = 0; i < mesh.count; i++) {
    const o = i * 3;
    const nx = mesh.normals[o]!;
    const ny = mesh.normals[o + 1]!;
    const nz = mesh.normals[o + 2]!;
    p.set(mesh.positions[o]!, mesh.positions[o + 1]!, mesh.positions[o + 2]!);
    const near = solids.filter((s, k) => Vector3.Distance(s.center, p) < reachOf[k]!);
    const { accent } = mesh.zones[i]!;
    // Faint fill so nothing is pure black.
    let sr = 0.05 + accent[0] * 0.03;
    let sg = 0.055 + accent[1] * 0.03;
    let sb = 0.07 + accent[2] * 0.03;
    let dx = nx * 0.1;
    let dy = ny * 0.1;
    let dz = nz * 0.1;
    for (const light of lights.near(p)) {
      const lx = light.position.x - p.x;
      const ly = light.position.y - p.y;
      const lz = light.position.z - p.z;
      const d2 = lx * lx + ly * ly + lz * lz;
      if (d2 > reach2) continue;
      const d = Math.sqrt(d2) || 1e-3;
      const facing = ((nx * lx + ny * ly + nz * lz) / d + 0.12) / 1.12;
      if (facing <= 0) continue;
      if (near.some((s) => blocked(s, p, light.position))) continue;
      const power = (facing * (1 - d2 / reach2) ** 2) / (d2 + 0.8);
      const [r, g, b] = light.color;
      sr += r * power;
      sg += g * power;
      sb += b * power;
      const w = ((r + g + b) * power) / d;
      dx += lx * w;
      dy += ly * w;
      dz += lz * w;
    }
    const len = Math.hypot(dx, dy, dz) || 1;
    const ao = mesh.occlusion[i]!;
    mesh.light[o] = sr * ao;
    mesh.light[o + 1] = sg * ao;
    mesh.light[o + 2] = sb * ao;
    mesh.direction[o] = dx / len;
    mesh.direction[o + 1] = dy / len;
    mesh.direction[o + 2] = dz / len;
  }
}

/** Longest stretch of tunnel in one chunk. */
const CHUNK = 44;

/** Split a path into runs: halls on their own, tunnels in pieces. */
function runs(rings: readonly Ring[]): [from: number, to: number][] {
  const out: [number, number][] = [];
  let from = 0;
  for (let k = 1; k < rings.length; k++) {
    const last = k === rings.length - 1;
    const step = !last && isStep(rings[k]!, rings[k + 1]!);
    const full = !isHall(rings[k]!) && rings[k]!.s - rings[from]!.s >= CHUNK;
    if (last || step || full) {
      out.push([from, k]);
      from = k;
    }
  }
  return out;
}

export function buildLevelVisual(level: Level): LevelVisual {
  const { sections, openings } = level;
  const b = new LevelBuilder(openings);
  const doorAt = new Map(level.doors.map((d) => [d.ring, d.kind]));
  const drawn = new Set<Solid>();

  sections.forEach(({ path, opening }, index) => {
    const { rings } = path;
    const mouths = openings.filter((o) => o.room.path === path);
    const inMouth = (r: Ring) =>
      isHall(r) && mouths.some((o) => Math.abs(r.s - o.room.ring.s - o.z) < 5.2);
    const spacing = 8;
    let nextFrame = 4;
    let nextLamp = 8;
    let previous = rings[0]!;
    const frames: Ring[] = [];

    for (const [from, to] of runs(rings)) {
      b.begin(index);
      b.tunnel(path, from, to);
      if (from === 0) {
        if (opening) b.frame(rings[0]!, { width: 1, depth: 0.42, layer: LAYER.hazard, glow: 2.8 });
        else {
          b.cap(rings[0]!, true);
          b.fan(rings[0]!, true);
        }
      }
      if (to === rings.length - 1) {
        b.cap(rings[to]!, false);
        b.fan(rings[to]!, false);
      }
      for (const o of mouths) if (o.room.from >= from && o.room.from <= to - 1) b.openingWall(o);

      for (let k = from; k < to; k++) {
        const ring = rings[k]!;
        const door = doorAt.get(ring);
        if (door) {
          const zone = { ...ring.zone, accent: DOOR_COLORS[door] };
          b.frame({ ...ring, zone }, { width: 1.5, depth: 0.5, layer: LAYER.hazard, glow: 2.8 });
          nextFrame = ring.s + spacing - 0.1;
          nextLamp = ring.s + spacing / 2 - 0.1;
        } else if (ring.zone !== previous.zone && ring.halfW === previous.halfW) {
          // Bulkhead: hazard-striped, deeper and brighter than a normal frame.
          b.frame(ring, { width: 1.3, depth: 0.42, layer: LAYER.hazard, glow: 2.8 });
          nextFrame = ring.s + spacing - 0.1;
          nextLamp = ring.s + spacing / 2 - 0.1;
        } else if (ring.s >= nextFrame && !inMouth(ring)) {
          b.frame(ring, { width: 0.5, depth: 0.32, layer: LAYER.metal, glow: 2.4 });
          b.chevron(ring);
          frames.push(ring);
          nextFrame = ring.s + spacing - 0.1;
        } else if (ring.s >= nextLamp) {
          // The reactor has heavy coils where other zones have lamps.
          if (ring.zone.style === 'reactor' && !isHall(ring)) {
            b.frame(ring, { width: 1.1, depth: 0.36, layer: LAYER.machine, glow: 1.1 });
          } else b.lamps(ring);
          nextLamp = ring.s + spacing - 0.1;
        }
        previous = ring;
      }
      decorate(b, rings.slice(from, to + 1));

      const first = rings[from]!;
      if (isHall(first)) {
        const length = rings[to]!.s - first.s;
        if (length > 20) b.pad(first, length / 2, Math.min(4, first.halfW * 0.35));
      }
      for (const s of level.solids) {
        const here = rings
          .slice(from, to)
          .some((r) => r.zone === s.zone && Vector3.Distance(r.center, s.center) < r.halfW + 3);
        if (!here || drawn.has(s)) continue;
        drawn.add(s);
        b.solid(s);
      }
      windows(b, frames.splice(0), mouths);
    }
  });

  // Walls stop light, so a section only sees itself and the ones it opens into.
  const neighbours = sections.map((s, i) => {
    const out = new Set([i]);
    sections.forEach((other, j) => {
      if (s.opening?.room.path === other.path || other.opening?.room.path === s.path) out.add(j);
    });
    return out;
  });
  const grids = neighbours.map((set) => new LightGrid(b.lights.filter((l) => set.has(l.section))));
  for (const c of b.chunks) bake(c.surface, grids[c.section]!, level.solids);
  return { chunks: b.chunks, lights: b.lights, fans: b.fans };
}

/** Pipes and light lines along the walls of a tunnel. */
function decorate(b: LevelBuilder, rings: readonly Ring[]): void {
  for (let from = 0; from + 1 < rings.length;) {
    const { zone } = rings[from]!;
    let to = from + 1;
    while (to + 1 < rings.length && rings[to]!.zone === zone) to++;
    const run = rings.slice(from, to + 1).filter((r) => !isHall(r));
    for (const side of [-1, 1]) {
      if (run.length < 2) break;
      if (zone.style === 'pipes') {
        const y = (r: Ring) => r.halfH - CHAMFER;
        b.pipe(run, (r) => [side * (r.halfW - 0.17), y(r) - 0.2], 0.15, LAYER.metal);
        b.pipe(run, (r) => [side * (r.halfW - 0.13), y(r) - 0.52], 0.09, LAYER.hazard);
      } else if (zone.style === 'coolant') {
        b.pipe(run, (r) => [side * (r.halfW - 0.2), -r.halfH + CHAMFER + 0.25], 0.2, LAYER.metal);
        b.conduit(run, side, -3.5 + CHAMFER + 0.62, 0.05, 1.6);
      } else if (zone.style === 'reactor') {
        for (const y of [-0.75, 0.75]) b.conduit(run, side, y, 0.035, 1.6);
      }
    }
    from = to;
  }
}

/** Windows between frames: small ones in corridors, large ones in halls. */
function windows(b: LevelBuilder, frames: readonly Ring[], mouths: readonly Opening[]): void {
  for (let i = 0; i + 1 < frames.length; i++) {
    const a = frames[i]!;
    const c = frames[i + 1]!;
    if (!a.zone.windows || a.zone !== c.zone || a.halfW !== c.halfW) continue;
    const gap = c.s - a.s;
    // Only where the wall between the two frames is flat.
    if (Vector3.Distance(at(a, 0, 0, gap), c.center) > 0.01) continue;
    const wide = isHall(a);
    for (const side of [-1, 1]) {
      if (wide && mouths.some((o) => o.side === side)) continue;
      if (wide) b.window(a, side, gap / 2, 0.5, gap / 2 - 1, Math.min(3.6, a.halfH - 2.8));
      else b.window(a, side, gap / 2, 0.35, gap / 2 - 1, 1.1);
    }
  }
}
