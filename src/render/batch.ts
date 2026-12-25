import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Matrix, Vector3, type Quaternion } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Rgb } from '../world/path';
import type { HullMesh } from './hull';
import { hullMesh } from './meshes';

/** All copies of one model, drawn in a single call. Refilled every frame. */
export class Batch {
  private readonly mesh: Mesh;
  private readonly matrices: Float32Array;
  private readonly tints: Float32Array;
  private readonly matrix = new Matrix();
  private readonly scale = new Vector3();
  private count = 0;

  constructor(
    scene: Scene,
    name: string,
    material: ShaderMaterial,
    model: HullMesh,
    private readonly capacity: number,
  ) {
    this.mesh = hullMesh(scene, name, material, model);
    this.matrices = new Float32Array(capacity * 16);
    this.tints = new Float32Array(capacity * 4);
    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, false);
    this.mesh.thinInstanceSetBuffer('tint', this.tints, 4, false);
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.setEnabled(false);
  }

  /** `glow` colours the self-lit parts; `flash` 0..1 turns the whole thing white. */
  add(position: Vector3, rotation: Quaternion, size: number, glow: Rgb, flash = 0): void {
    if (this.count >= this.capacity) return;
    this.scale.setAll(size);
    Matrix.ComposeToRef(this.scale, rotation, position, this.matrix);
    this.matrix.copyToArray(this.matrices, this.count * 16);
    const k = this.count * 4;
    this.tints[k] = glow[0];
    this.tints[k + 1] = glow[1];
    this.tints[k + 2] = glow[2];
    this.tints[k + 3] = flash;
    this.count++;
  }

  /** Upload what was added since the last flush. */
  flush(): void {
    this.mesh.setEnabled(this.count > 0);
    if (this.count > 0) {
      this.mesh.thinInstanceCount = this.count;
      this.mesh.thinInstanceBufferUpdated('matrix');
      this.mesh.thinInstanceBufferUpdated('tint');
    }
    this.count = 0;
  }
}
