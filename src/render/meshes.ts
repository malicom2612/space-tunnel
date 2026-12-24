import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Scene } from '@babylonjs/core/scene';
import type { GlowMesh, SurfaceMesh } from '../world/levelVisual';
import type { HullMesh } from './hull';

type Channel = [data: ArrayLike<number>, stride: number];

export function makeMesh(
  scene: Scene,
  name: string,
  material: ShaderMaterial,
  channels: Record<string, Channel>,
  indices?: number[],
  updatable = false,
): Mesh {
  const mesh = new Mesh(name, scene);
  for (const [kind, [data, stride]] of Object.entries(channels)) {
    mesh.setVerticesData(kind, new Float32Array(data), updatable, stride);
  }
  const count = channels.position![0].length / 3;
  mesh.setIndices(indices ?? Array.from({ length: count }, (_, i) => i));
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}

export const surfaceMesh = (scene: Scene, m: ShaderMaterial, s: SurfaceMesh) =>
  makeMesh(
    scene,
    'surface',
    m,
    {
      position: [s.positions, 3],
      normal: [s.normals, 3],
      tangent3: [s.tangents, 3],
      uvl: [s.uvl, 3],
      light: [s.light, 3],
      direction: [s.direction, 3],
    },
    s.indices,
  );

export const glowMesh = (scene: Scene, name: string, m: ShaderMaterial, g: GlowMesh) =>
  makeMesh(scene, name, m, {
    position: [g.positions, 3],
    color: [g.colors, 4],
    along: [g.along, 1],
  });

export const hullMesh = (scene: Scene, name: string, m: ShaderMaterial, h: HullMesh) =>
  makeMesh(scene, name, m, {
    position: [h.positions, 3],
    normal: [h.normals, 3],
    color: [h.colors, 4],
  });
