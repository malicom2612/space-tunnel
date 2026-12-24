import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { makeTriangle, type Triangle } from '../sim/collision';

export type Rgb = readonly [number, number, number];

/** Flat-shaded, vertex-coloured triangles. Positions/colours are 3 floats per vertex. */
export interface MeshData {
  positions: number[];
  colors: number[];
  triangles: Triangle[];
}

export function emptyMesh(): MeshData {
  return { positions: [], colors: [], triangles: [] };
}

/**
 * Append a triangle whose normal is (b-a)×(c-a). `solid: false` draws it
 * without adding it to collision (decorations).
 */
export function addTriangle(
  mesh: MeshData,
  a: Vector3,
  b: Vector3,
  c: Vector3,
  color: Rgb | readonly [Rgb, Rgb, Rgb],
  solid = true,
): void {
  const tri = makeTriangle(a, b, c);
  if (!tri) return;
  [a, b, c].forEach((v, i) => {
    mesh.positions.push(v.x, v.y, v.z);
    mesh.colors.push(...(typeof color[0] === 'number' ? (color as Rgb) : (color[i] as Rgb)));
  });
  if (solid) mesh.triangles.push(tri);
}

export function addQuad(
  mesh: MeshData,
  a: Vector3,
  b: Vector3,
  c: Vector3,
  d: Vector3,
  color: Rgb,
  solid = true,
): void {
  addTriangle(mesh, a, b, c, color, solid);
  addTriangle(mesh, a, c, d, color, solid);
}
