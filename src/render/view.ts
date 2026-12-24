import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import type { Bolt } from '../sim/bolts';
import { raycast } from '../sim/collision';
import { localAxis } from '../sim/ship';
import { addTriangle, emptyMesh, type MeshData, type Rgb } from '../world/meshData';

const MAX_BOLTS = 12;

export interface Pose {
  position: Vector3;
  orientation: Quaternion;
}

/** Babylon scene: the level, the camera and the few moving things. */
export class View {
  readonly engine: Engine;
  private readonly scene: Scene;
  private readonly camera: TargetCamera;
  private readonly shipMesh: Mesh;
  private readonly boltMeshes: Mesh[] = [];
  private readonly instrumentation: SceneInstrumentation;
  private level: MeshData = emptyMesh();
  thirdPerson = false;

  constructor(canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, { powerPreference: 'high-performance' });
    this.scene = new Scene(this.engine);
    const fog = new Color3(0.02, 0.024, 0.05);
    this.scene.clearColor = new Color4(fog.r, fog.g, fog.b, 1);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogDensity = 0.011;
    this.scene.fogColor = fog;
    this.scene.skipPointerMovePicking = true;

    this.camera = new TargetCamera('camera', Vector3.Zero(), this.scene);
    this.camera.minZ = 0.1;
    this.camera.maxZ = 600;
    this.camera.rotationQuaternion = Quaternion.Identity();
    this.camera.updateUpVectorFromRotation = true;

    this.shipMesh = this.buildShip();
    for (let i = 0; i < MAX_BOLTS; i++) this.boltMeshes.push(this.buildBolt(i));
    this.instrumentation = new SceneInstrumentation(this.scene);
    this.resize();
  }

  setLevel(data: MeshData): void {
    this.level = data;
    const mesh = this.toMesh('level', data);
    mesh.freezeWorldMatrix();
  }

  private toMesh(name: string, data: MeshData): Mesh {
    const mesh = new Mesh(name, this.scene);
    const vertices = new VertexData();
    const count = data.positions.length / 3;
    vertices.positions = data.positions;
    vertices.indices = Array.from({ length: count }, (_, i) => i);
    const colors = new Array<number>(count * 4).fill(1);
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) colors[i * 4 + k] = data.colors[i * 3 + k]!;
    }
    vertices.colors = colors;
    vertices.applyToMesh(mesh);
    // Lighting is baked into vertex colours.
    const material = new StandardMaterial(`${name}-material`, this.scene);
    material.disableLighting = true;
    material.emissiveColor = Color3.White();
    material.backFaceCulling = false;
    material.freeze();
    mesh.material = material;
    mesh.isPickable = false;
    return mesh;
  }

  private buildShip(): Mesh {
    const data = emptyMesh();
    const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
    const nose = v(0, 0, 0.9);
    const top = v(0, 0.22, -0.4);
    const bottom = v(0, -0.15, -0.4);
    const left = v(-0.7, -0.05, -0.55);
    const right = v(0.7, -0.05, -0.55);
    const faces: [Vector3, Vector3, Vector3, Rgb][] = [
      [nose, top, left, [0.55, 0.65, 0.8]],
      [nose, right, top, [0.42, 0.5, 0.65]],
      [nose, left, bottom, [0.25, 0.3, 0.4]],
      [nose, bottom, right, [0.2, 0.24, 0.34]],
      [top, bottom, left, [0.1, 0.9, 1]],
      [top, right, bottom, [1, 0.55, 0.1]],
    ];
    for (const [a, b, c, color] of faces) addTriangle(data, a, b, c, color, false);
    const mesh = this.toMesh('ship', data);
    mesh.rotationQuaternion = Quaternion.Identity();
    mesh.setEnabled(false);
    return mesh;
  }

  private buildBolt(index: number): Mesh {
    const data = emptyMesh();
    const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
    const s = 0.08;
    const ring = [v(s, 0, 0), v(0, s, 0), v(-s, 0, 0), v(0, -s, 0)];
    for (let i = 0; i < 4; i++) {
      for (const tip of [v(0, 0, 0.7), v(0, 0, -0.7)]) {
        addTriangle(data, ring[i]!, ring[(i + 1) % 4]!, tip, [1, 0.95, 0.4], false);
      }
    }
    const mesh = this.toMesh(`bolt${index}`, data);
    mesh.rotationQuaternion = Quaternion.Identity();
    mesh.setEnabled(false);
    return mesh;
  }

  render(pose: Pose, bolts: readonly Bolt[]): void {
    const rotation = this.camera.rotationQuaternion!;
    rotation.copyFrom(pose.orientation);
    this.camera.position.copyFrom(pose.position);
    this.shipMesh.setEnabled(this.thirdPerson);
    if (this.thirdPerson) {
      this.shipMesh.position.copyFrom(pose.position);
      this.shipMesh.rotationQuaternion!.copyFrom(pose.orientation);
      // Chase camera, pulled in so it never ends up behind a wall.
      const offset = localAxis(pose.orientation, 0, 1.3, -4.5);
      const length = offset.length();
      const dir = offset.scale(1 / length);
      const hit = raycast(this.level.triangles, pose.position, dir, length + 0.3);
      const reach = hit === null ? length : Math.max(0, hit - 0.3);
      this.camera.position.addInPlace(dir.scale(reach));
    }

    this.boltMeshes.forEach((mesh, i) => {
      const bolt = bolts[i];
      mesh.setEnabled(!!bolt);
      if (!bolt) return;
      mesh.position.copyFrom(bolt.position);
      const dir = bolt.velocity.normalizeToNew();
      Quaternion.FromUnitVectorsToRef(Vector3.Forward(), dir, mesh.rotationQuaternion!);
    });
    this.scene.render();
  }

  resize(): void {
    // Cap the pixel ratio: phones at 3x would render 9x the pixels for little gain.
    const coarse = matchMedia('(pointer: coarse)').matches;
    const ratio = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
    this.engine.setHardwareScalingLevel(1 / ratio);
    this.engine.resize();
  }

  get drawCalls(): number {
    return this.instrumentation.drawCallsCounter.current;
  }
}
