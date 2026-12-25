import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { outline2d, TUNNEL, type Rgb, type Ring } from '../world/path';
import { HullMesh } from './hull';

/** Enemies, the boss, pickups and doors. All face +z; glowing parts take the instance colour. */

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

const STEEL: Rgb = [0.34, 0.36, 0.4];
const PLATE: Rgb = [0.2, 0.21, 0.24];
const DARK: Rgb = [0.06, 0.065, 0.075];
const RUST: Rgb = [0.42, 0.13, 0.05];
const BONE: Rgb = [0.55, 0.53, 0.48];
const LIT: Rgb = [1, 1, 1];

type Section = [z: number, w: number, h: number, x?: number, y?: number];

/** Eight-sided tube through sections given as z, half width, half height, centre. */
function tube(h: HullMesh, sections: Section[], color: Rgb, glow = 0): void {
  h.loft(
    sections.map(([z, w, hh, x = 0, y = 0]) =>
      Array.from({ length: 8 }, (_, i) => {
        const a = ((i + 0.5) / 8) * Math.PI * 2;
        return v(x + Math.cos(a) * w * 1.08, y + Math.sin(a) * hh * 1.08, z);
      }),
    ),
    color,
    glow,
  );
}

/** Box from its centre and half sizes, optionally narrower at the front. */
function box(
  h: HullMesh,
  [x, y, z]: [number, number, number],
  [a, b, c]: [number, number, number],
  color: Rgb,
  glow = 0,
  taper = 1,
): void {
  const face = (dz: number, k: number) => [
    v(x - a * k, y - b * k, z + dz),
    v(x + a * k, y - b * k, z + dz),
    v(x + a * k, y + b * k, z + dz),
    v(x - a * k, y + b * k, z + dz),
  ];
  h.loft([face(-c, 1), face(c, taper)], color, glow);
}

function ball(h: HullMesh, r: number, color: Rgb, glow = 0, at: Section = [0, 1, 1]): void {
  const [z0, , , x = 0, y = 0] = at;
  const rings = [-0.92, -0.6, 0, 0.6, 0.92];
  tube(
    h,
    rings.map((k) => {
      const w = r * Math.sqrt(1 - k * k);
      return [z0 + k * r, w, w, x, y];
    }),
    color,
    glow,
  );
}

/** Slow and heavy: a wide armoured drone with one big gun and a single eye. */
export function buildGunner(): HullMesh {
  const h = new HullMesh();
  tube(
    h,
    [
      [-0.85, 0.35, 0.3],
      [-0.55, 0.68, 0.52],
      [0.25, 0.72, 0.55],
      [0.6, 0.42, 0.34],
    ],
    STEEL,
  );
  // Brow plate over a wide eye.
  box(h, [0, 0.42, 0.35], [0.55, 0.14, 0.4], RUST, 0, 0.7);
  box(h, [0, 0.12, 0.62], [0.34, 0.07, 0.06], LIT, 1);
  // The gun hangs below.
  box(h, [0, -0.5, 0.1], [0.2, 0.18, 0.5], PLATE);
  tube(
    h,
    [
      [0.5, 0.13, 0.13, 0, -0.5],
      [1.35, 0.1, 0.1, 0, -0.5],
    ],
    DARK,
  );
  tube(
    h,
    [
      [1.2, 0.15, 0.15, 0, -0.5],
      [1.42, 0.13, 0.13, 0, -0.5],
    ],
    LIT,
    1,
  );
  for (const s of [-1, 1]) {
    // Lift pods on short arms.
    box(h, [s * 0.82, 0.02, -0.1], [0.18, 0.1, 0.2], PLATE);
    tube(
      h,
      [
        [-0.55, 0.16, 0.26, s * 1.08, 0],
        [-0.3, 0.22, 0.36, s * 1.08, 0],
        [0.3, 0.2, 0.34, s * 1.08, 0],
        [0.5, 0.1, 0.18, s * 1.08, 0],
      ],
      STEEL,
    );
    box(h, [s * 1.08, 0, -0.57], [0.1, 0.18, 0.02], LIT, 1);
  }
  return h;
}

/** Fast: a narrow dart with four forward claws. */
export function buildChaser(): HullMesh {
  const h = new HullMesh();
  tube(
    h,
    [
      [-0.9, 0.12, 0.12],
      [-0.5, 0.3, 0.26],
      [0.2, 0.26, 0.22],
      [0.75, 0.05, 0.05],
    ],
    DARK,
  );
  tube(
    h,
    [
      [-1.05, 0.14, 0.14],
      [-0.86, 0.17, 0.17],
    ],
    LIT,
    1,
  );
  for (let i = 0; i < 4; i++) {
    const a = ((i + 0.5) / 4) * Math.PI * 2;
    const p = (r: number, z: number, da = 0) => v(Math.cos(a + da) * r, Math.sin(a + da) * r, z);
    // Blade: out from the hull, then hooked forward to a tip.
    const blade = (r: number, z: number, t: number, depth: number) => [
      p(r, z - depth, -t),
      p(r, z - depth, t),
      p(r, z + depth, t),
      p(r, z + depth, -t),
    ];
    h.loft([blade(0.2, -0.35, 0.3, 0.25), blade(0.78, 0, 0.07, 0.2)], RUST);
    h.loft([blade(0.78, 0, 0.07, 0.2), blade(0.42, 1.15, 0.03, 0.03)], BONE);
    h.quad(
      p(0.3, -0.2, 0.16),
      p(0.72, -0.02, 0.09),
      p(0.72, 0.06, 0.09),
      p(0.3, -0.08, 0.16),
      LIT,
      1,
    );
  }
  ball(h, 0.17, LIT, 1, [0.55, 1, 1]);
  return h;
}

/** The part of a turret bolted to the wall; +z points away from it. */
export function buildTurretBase(): HullMesh {
  const h = new HullMesh();
  tube(
    h,
    [
      [-0.95, 1.25, 1.25],
      [-0.6, 1.15, 1.15],
      [-0.45, 0.95, 0.95],
    ],
    PLATE,
  );
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    box(h, [Math.cos(a) * 1.05, Math.sin(a) * 1.05, -0.6], [0.24, 0.24, 0.3], RUST, 0, 0.8);
  }
  return h;
}

/** Turret head: twin barrels on a ball. */
export function buildTurretHead(): HullMesh {
  const h = new HullMesh();
  ball(h, 0.72, STEEL);
  box(h, [0, 0.12, 0.35], [0.5, 0.36, 0.4], PLATE, 0, 0.75);
  box(h, [0, 0.42, 0.66], [0.2, 0.06, 0.1], LIT, 1);
  for (const s of [-1, 1]) {
    tube(
      h,
      [
        [0.2, 0.14, 0.14, s * 0.32, -0.08],
        [1.35, 0.09, 0.09, s * 0.32, -0.08],
      ],
      DARK,
    );
    tube(
      h,
      [
        [1.25, 0.12, 0.12, s * 0.32, -0.08],
        [1.4, 0.11, 0.11, s * 0.32, -0.08],
      ],
      LIT,
      1,
    );
  }
  return h;
}

/** The Core Warden, about 11 units across. Weak points are separate models. */
export function buildBoss(): HullMesh {
  const h = new HullMesh();
  // Torso with a waist, wider at the shoulders.
  const slice = (y: number, w: number, d: number, z = 0) => [
    v(-w, y, z - d * 0.7),
    v(-w * 0.6, y, z - d),
    v(w * 0.6, y, z - d),
    v(w, y, z - d * 0.7),
    v(w, y, z + d * 0.5),
    v(w * 0.45, y, z + d),
    v(-w * 0.45, y, z + d),
    v(-w, y, z + d * 0.5),
  ];
  h.loft([slice(-4.2, 0.5, 0.5), slice(-2.6, 1.5, 1.4), slice(-1.7, 1.2, 1.2)], PLATE);
  h.loft(
    [slice(-1.7, 1.2, 1.2), slice(-0.8, 2.6, 2.4), slice(1.6, 3.1, 2.8), slice(2.6, 2.1, 1.9)],
    STEEL,
  );
  // Collar and head, pushed forward like a bull's.
  h.loft([slice(2.6, 1.5, 1.3, 0.4), slice(3.1, 1.3, 1.2, 0.8)], DARK);
  h.loft([slice(3.0, 1, 1, 1.4), slice(3.7, 1.15, 1.2, 1.5), slice(4.4, 0.6, 0.7, 1.2)], RUST);
  box(h, [0, 3.65, 2.72], [0.75, 0.12, 0.1], LIT, 1);
  for (const s of [-1, 1]) {
    // Horns.
    h.loft(
      [
        [v(s * 1, 3.9, 1.2), v(s * 1, 3.9, 1.7), v(s * 1, 4.3, 1.7), v(s * 1, 4.3, 1.2)],
        [v(s * 2.1, 4.3, 1.7), v(s * 2.1, 4.3, 1.9), v(s * 2.1, 4.5, 1.9), v(s * 2.1, 4.5, 1.7)],
        [
          v(s * 2.3, 5.2, 2.6),
          v(s * 2.3, 5.2, 2.65),
          v(s * 2.3, 5.25, 2.65),
          v(s * 2.3, 5.25, 2.6),
        ],
      ],
      BONE,
    );
    // Shoulder housing around the vent.
    box(h, [s * 3.7, 2.3, -0.75], [1.35, 1.35, 0.7], RUST);
    box(h, [s * 3.7, 3.5, 0.2], [1.3, 0.2, 1], RUST);
    box(h, [s * 3.7, 1.1, 0.2], [1.3, 0.2, 1], RUST);
    // Arm: upper part, elbow, long cannon.
    box(h, [s * 4, 0.1, -0.2], [0.55, 0.9, 0.6], PLATE);
    ball(h, 0.75, DARK, 0, [0, 1, 1, s * 4, -1]);
    tube(
      h,
      [
        [-1.4, 0.55, 0.55, s * 4, -1],
        [0.3, 0.85, 0.85, s * 4, -1],
        [2.2, 0.6, 0.6, s * 4, -1],
        [3.6, 0.42, 0.42, s * 4, -1],
      ],
      STEEL,
    );
    tube(
      h,
      [
        [3.4, 0.55, 0.55, s * 4, -1],
        [3.9, 0.5, 0.5, s * 4, -1],
      ],
      LIT,
      1,
    );
    // Ribs that frame the core.
    h.loft(
      [
        [v(s * 2.2, 1.9, 1.6), v(s * 2.6, 1.9, 1.6), v(s * 2.6, 2.2, 1.6), v(s * 2.2, 2.2, 1.6)],
        [v(s * 1.6, 1.6, 3.4), v(s * 1.9, 1.6, 3.4), v(s * 1.9, 1.9, 3.4), v(s * 1.6, 1.9, 3.4)],
        [
          v(s * 1.6, -1.2, 3.4),
          v(s * 1.9, -1.2, 3.4),
          v(s * 1.9, -0.9, 3.4),
          v(s * 1.6, -0.9, 3.4),
        ],
        [
          v(s * 1.4, -1.4, 1.6),
          v(s * 1.8, -1.4, 1.6),
          v(s * 1.8, -1.1, 1.6),
          v(s * 1.4, -1.1, 1.6),
        ],
      ],
      BONE,
    );
    box(h, [s * 2.4, 0.4, 2.0], [0.1, 1, 0.12], LIT, 1);
    // Back struts that hold the generator.
    box(h, [s * 1.5, 0.8, -3.1], [0.25, 1.5, 0.7], PLATE);
  }
  // Thruster glow under the waist.
  h.loft([slice(-4.35, 0.42, 0.42), slice(-4.15, 0.55, 0.55)], LIT, 1);
  return h;
}

/** Weak point of radius 1: a lamp in a cage. */
export function buildWeakPoint(): HullMesh {
  const h = new HullMesh();
  ball(h, 0.82, LIT, 1);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const p = (r: number, z: number, da: number) =>
      v(Math.cos(a + da) * r, Math.sin(a + da) * r, z);
    const cut = (r: number, z: number) => [
      p(r, z, -0.12),
      p(r, z, 0.12),
      p(r + 0.12, z, 0.1),
      p(r + 0.12, z, -0.1),
    ];
    h.loft([cut(0.35, 0.86), cut(0.78, 0.5), cut(0.9, 0), cut(0.78, -0.5)], DARK);
  }
  return h;
}

export function buildMissile(): HullMesh {
  const h = new HullMesh();
  tube(
    h,
    [
      [-0.5, 0.1, 0.1],
      [0.25, 0.1, 0.1],
      [0.4, 0.07, 0.07],
      [0.55, 0.01, 0.01],
    ],
    BONE,
  );
  tube(
    h,
    [
      [0.02, 0.115, 0.115],
      [0.16, 0.115, 0.115],
    ],
    LIT,
    1,
  );
  for (let i = 0; i < 4; i++) {
    const a = ((i + 0.5) / 4) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    h.quad(
      v(c * 0.08, s * 0.08, -0.5),
      v(c * 0.28, s * 0.28, -0.56),
      v(c * 0.28, s * 0.28, -0.4),
      v(c * 0.08, s * 0.08, -0.15),
      RUST,
    );
  }
  return h;
}

/** Green cross. */
export function buildHealth(): HullMesh {
  const h = new HullMesh();
  for (const z of [-0.1, 0.1]) {
    box(h, [0, 0, z], [0.5, 0.17, 0.02], LIT, 1);
    box(h, [0, 0, z], [0.17, 0.5, 0.025], LIT, 1);
  }
  box(h, [0, 0, 0], [0.58, 0.24, 0.08], PLATE);
  box(h, [0, 0, 0], [0.24, 0.58, 0.075], PLATE);
  return h;
}

/** Glowing cell between two caps. */
export function buildEnergy(): HullMesh {
  const h = new HullMesh();
  const col = (y: number, r: number) =>
    Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2;
      return v(Math.cos(a) * r, y, Math.sin(a) * r);
    });
  h.loft([col(-0.4, 0.2), col(-0.2, 0.27), col(0.2, 0.27), col(0.4, 0.2)], LIT, 1);
  h.loft([col(0.36, 0.34), col(0.56, 0.24)], STEEL);
  h.loft([col(-0.56, 0.24), col(-0.36, 0.34)], STEEL);
  return h;
}

/** Shell drum for the scatter gun. */
export function buildDrum(): HullMesh {
  const h = new HullMesh();
  tube(
    h,
    [
      [-0.22, 0.46, 0.46],
      [0.22, 0.46, 0.46],
    ],
    PLATE,
  );
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    tube(
      h,
      [
        [-0.3, 0.1, 0.1, Math.cos(a) * 0.28, Math.sin(a) * 0.28],
        [0.3, 0.1, 0.1, Math.cos(a) * 0.28, Math.sin(a) * 0.28],
      ],
      LIT,
      1,
    );
  }
  return h;
}

/** Flat ring facing +z. */
function hoop(h: HullMesh, n: number, inner: number, outer: number, thick: number): void {
  const cut = (i: number) => {
    const a = (i / n) * Math.PI * 2;
    const p = (r: number, z: number) => v(Math.cos(a) * r, Math.sin(a) * r, z);
    return [p(inner, -thick), p(outer, -thick), p(outer, thick), p(inner, thick)];
  };
  for (let i = 0; i < n; i++) {
    const a = cut(i);
    const b = cut(i + 1);
    for (let k = 0; k < 4; k++) {
      h.quad(a[k]!, b[k]!, b[(k + 1) % 4]!, a[(k + 1) % 4]!, LIT, 1);
    }
  }
}

/** Training ring to fly through, radius 1. */
export function buildGate(): HullMesh {
  const h = new HullMesh();
  hoop(h, 32, 0.93, 1.02, 0.05);
  return h;
}

/** Training light to look at. */
export function buildBeacon(): HullMesh {
  const h = new HullMesh();
  ball(h, 0.45, LIT, 1);
  hoop(h, 24, 0.86, 0.95, 0.04);
  return h;
}

/** Key card in a ring. */
export function buildKey(): HullMesh {
  const h = new HullMesh();
  box(h, [0, 0, 0], [0.34, 0.5, 0.05], PLATE);
  for (const z of [-0.07, 0.07]) {
    box(h, [0, 0.12, z], [0.25, 0.26, 0.015], LIT, 1);
    box(h, [0, -0.32, z], [0.25, 0.07, 0.015], LIT, 1);
  }
  hoop(h, 20, 0.86, 0.95, 0.04);
  return h;
}

/** Left half of a tunnel door. The right half is the same, turned over. */
export function buildDoor(): HullMesh {
  const h = new HullMesh();
  const shape = outline2d({ ...TUNNEL } as Ring);
  const t = 0.3;
  // Slightly slanted edge, so the halves interlock.
  const half = [...shape.filter(([x]) => x < 0), [0.35, TUNNEL.halfH], [-0.35, -TUNNEL.halfH]] as [
    number,
    number,
  ][];
  half.sort((a, b) => Math.atan2(a[1], a[0] + 2) - Math.atan2(b[1], b[0] + 2));
  h.loft([half.map(([x, y]) => v(x, y, -t)), half.map(([x, y]) => v(x, y, t))], PLATE);
  for (const s of [-1, 1]) {
    const z = s * (t + 0.05);
    // Raised plates and the light bar along the seam.
    box(h, [-2.2, 1.55, z], [1.1, 0.75, 0.06], STEEL, 0, 0.94);
    box(h, [-2.35, -1.55, z], [1.1, 0.75, 0.06], STEEL, 0, 0.94);
    box(h, [-2.6, 0, z], [0.9, 0.28, 0.05], RUST, 0, 0.94);
    const bar = (y: number, dx: number) => v((y / TUNNEL.halfH) * 0.35 - dx, y, z + s * 0.02);
    h.quad(bar(-3.1, 0.16), bar(-3.1, 0.34), bar(3.1, 0.34), bar(3.1, 0.16), LIT, 1);
    // Half of a round lock in the middle.
    const n = 8;
    for (let i = 0; i < n; i++) {
      const p = (k: number, r: number) => {
        const a = Math.PI / 2 + (k / n) * Math.PI;
        return v(Math.cos(a) * r - 0.05, Math.sin(a) * r, z + s * 0.06);
      };
      h.quad(p(i, 0.62), p(i + 1, 0.62), p(i + 1, 0.85), p(i, 0.85), LIT, 1);
      h.tri(v(-0.05, 0, z + s * 0.05), p(i, 0.62), p(i + 1, 0.62), DARK);
    }
  }
  return h;
}
