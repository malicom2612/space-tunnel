import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Rgb } from '../world/path';
import { HullMesh } from './hull';

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

const PAINT: Rgb = [0.42, 0.45, 0.5];
const PANEL: Rgb = [0.2, 0.22, 0.26];
const DARK: Rgb = [0.06, 0.065, 0.08];
const GLASS: Rgb = [0.02, 0.06, 0.09];
const TRIM: Rgb = [0.85, 0.28, 0.03];
const GLOW: Rgb = [0.3, 1.4, 2];

/** Fuselage section: a hexagon, wider at the waist. */
const hex = (z: number, w: number, top: number, bottom: number, y = 0) => [
  v(-w * 0.55, y + top, z),
  v(w * 0.55, y + top, z),
  v(w, y, z),
  v(w * 0.5, y - bottom, z),
  v(-w * 0.5, y - bottom, z),
  v(-w, y, z),
];

const circle = (x: number, y: number, z: number, r: number, n = 8) =>
  Array.from({ length: n }, (_, i) => {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    return v(x + Math.cos(a) * r, y + Math.sin(a) * r, z);
  });

const slab = (z0: number, z1: number, x: number, y: number, t: number): Vector3[] => [
  v(x, y + t, z0),
  v(x, y + t, z1),
  v(x, y - t, z1),
  v(x, y - t, z0),
];

/** Engine nozzle centres, shared with the exhaust flames. */
export const ENGINES = [v(-0.3, -0.02, -0.98), v(0.3, -0.02, -0.98)];

/** Small twin-engine interceptor, nose toward +z, about 1.5 units wide. */
export function buildShipHull(): HullMesh {
  const h = new HullMesh();
  h.loft(
    [
      hex(1.15, 0.04, 0.02, 0.02, -0.04),
      hex(0.7, 0.15, 0.08, 0.07, -0.02),
      hex(0.2, 0.24, 0.15, 0.12),
      hex(-0.35, 0.28, 0.17, 0.14),
      hex(-0.8, 0.2, 0.12, 0.1),
    ],
    (side, k) => (side === 3 || side === 2 ? PANEL : k === 1 && side === 0 ? TRIM : PAINT),
  );
  // Canopy.
  h.loft(
    [
      [v(-0.03, 0.08, 0.62), v(0.03, 0.08, 0.62), v(0.03, 0.09, 0.62), v(-0.03, 0.09, 0.62)],
      [v(-0.12, 0.13, 0.3), v(0.12, 0.13, 0.3), v(0.06, 0.26, 0.25), v(-0.06, 0.26, 0.25)],
      [v(-0.12, 0.15, -0.1), v(0.12, 0.15, -0.1), v(0.06, 0.24, -0.1), v(-0.06, 0.24, -0.1)],
    ],
    GLASS,
  );
  for (const s of [-1, 1]) {
    // Swept wing, tip fin and light strip.
    h.loft(
      [slab(-0.7, 0.3, s * 0.2, -0.02, 0.035), slab(-0.72, -0.28, s * 0.74, -0.08, 0.015)],
      (side) => (side === 2 ? PANEL : PAINT),
    );
    h.loft(
      [
        [
          v(s * 0.72, -0.2, -0.78),
          v(s * 0.72, -0.2, -0.35),
          v(s * 0.76, -0.2, -0.35),
          v(s * 0.76, -0.2, -0.78),
        ],
        [
          v(s * 0.76, 0.14, -0.86),
          v(s * 0.76, 0.14, -0.62),
          v(s * 0.78, 0.14, -0.62),
          v(s * 0.78, 0.14, -0.86),
        ],
      ],
      TRIM,
    );
    h.quad(
      v(s * 0.24, 0.018, -0.66),
      v(s * 0.24, 0.018, -0.62),
      v(s * 0.7, -0.06, -0.66),
      v(s * 0.7, -0.06, -0.7),
      GLOW,
      1,
    );
    // Engine pod.
    const x = s * 0.3;
    h.loft(
      [
        circle(x, -0.02, 0.1, 0.07),
        circle(x, -0.02, -0.1, 0.125),
        circle(x, -0.02, -0.75, 0.13),
        circle(x, -0.02, -0.95, 0.1),
      ],
      (_, k) => (k === 1 ? PANEL : DARK),
    );
    const nozzle = circle(x, -0.02, -0.955, 0.08);
    for (let i = 1; i < 7; i++) h.tri(nozzle[0]!, nozzle[i]!, nozzle[i + 1]!, GLOW, 1);
    // Gun.
    h.loft([circle(s * 0.5, -0.09, 0.35, 0.02, 5), circle(s * 0.5, -0.08, -0.3, 0.025, 5)], DARK);
  }
  return h;
}

/**
 * Cockpit in camera space for an aspect of 1; x is stretched to the screen.
 * Everything hugs the screen edges, so the view ahead stays clear.
 */
export function buildCockpit(): HullMesh {
  const h = new HullMesh();
  const frame: Rgb = [0.09, 0.1, 0.12];
  const edge: Rgb = [0.18, 0.2, 0.23];
  // At z = 1 the visible half height is tan(0.45) = 0.483.
  for (const s of [-1, 1]) {
    const strut = (z: number, x: number, y: number, w: number) => [
      v(s * x, y, z),
      v(s * (x + w), y, z),
      v(s * (x + w), y, z - 0.05),
      v(s * x, y, z - 0.05),
    ];
    h.loft(
      [strut(1, 0.47, -0.52, 0.09), strut(1.05, 0.5, 0, 0.05), strut(0.95, 0.4, 0.52, 0.09)],
      (i) => (i === 3 ? edge : frame),
    );
    // Shoulder panel with a light line.
    h.quad(v(0, -0.45, 1), v(s * 0.3, -0.44, 1), v(s * 0.3, -0.6, 0.8), v(0, -0.6, 0.8), frame);
    h.quad(
      v(s * 0.3, -0.44, 1),
      v(s * 0.49, -0.37, 1),
      v(s * 0.55, -0.6, 0.8),
      v(s * 0.3, -0.6, 0.8),
      frame,
    );
    const line = (x: number, y: number) => v(s * x, y + 0.002, 0.985);
    h.quad(
      line(0, -0.453),
      line(0.3, -0.443),
      line(0.3, -0.447),
      line(0, -0.457),
      [0.1, 0.6, 0.8],
      1,
    );
    h.quad(
      line(0.3, -0.443),
      line(0.47, -0.38),
      line(0.47, -0.385),
      line(0.3, -0.447),
      [0.1, 0.6, 0.8],
      1,
    );
  }
  return h;
}

/** Fan blades around +z, radius 1. */
export function buildFan(): HullMesh {
  const h = new HullMesh();
  const blades = 7;
  const metal: Rgb = [0.3, 0.32, 0.36];
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2;
    const p = (r: number, da: number, z: number) =>
      v(Math.cos(a + da) * r, Math.sin(a + da) * r, z);
    h.quad(
      p(0.2, -0.3, -0.06),
      p(0.2, 0.3, 0.06),
      p(0.95, 0.42, 0.05),
      p(0.95, -0.02, -0.05),
      metal,
    );
  }
  h.loft([circle(0, 0, -0.05, 0.24, 12), circle(0, 0, 0.08, 0.2, 12)], PANEL);
  return h;
}
