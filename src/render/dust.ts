import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { mulberry32 } from '../core/rng';
import type { Materials } from './materials';
import { makeMesh } from './meshes';

const MAX = 500;

/**
 * Floating dust that streaks past at speed. Motes live in a box that wraps around
 * the camera; the vertex shader does all the work, so it costs one draw call.
 */
export class Dust {
  private readonly mesh: Mesh;
  private readonly material: ShaderMaterial;

  constructor(scene: Scene, materials: Materials) {
    this.material = materials.create('dust', {
      attributes: ['position', 'corner'],
      uniforms: ['velocity', 'accent'],
      blend: 'add',
    });
    const rng = mulberry32(31);
    const position: number[] = [];
    const corner: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < MAX; i++) {
      const p = [rng(), rng(), rng()];
      for (const [x, y] of [
        [-1, 0],
        [1, 0],
        [1, 1],
        [-1, 1],
      ] as const) {
        position.push(...p);
        corner.push(x, y);
      }
      indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    this.mesh = makeMesh(
      scene,
      'dust',
      this.material,
      { position: [position, 3], corner: [corner, 2] },
      indices,
    );
    this.mesh.alwaysSelectAsActiveMesh = true;
  }

  setCount(count: number): void {
    const sub = this.mesh.subMeshes[0]!;
    sub.indexCount = Math.min(MAX, count) * 6;
  }

  update(velocity: Vector3, accent: { r: number; g: number; b: number }): void {
    this.material.setVector3('velocity', velocity);
    this.material.setFloats('accent', [accent.r, accent.g, accent.b]);
  }
}
