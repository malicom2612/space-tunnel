import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import type { Bolt } from '../sim/bolts';
import { raycast } from '../sim/collision';
import { localAxis } from '../sim/ship';
import { buildLevelVisual } from '../world/levelVisual';
import type { Rgb } from '../world/path';
import type { Level } from '../world/testLevel';
import { HullMesh } from './hull';
import { Materials } from './materials';
import { glowMesh, hullMesh, surfaceMesh } from './meshes';
import { PROFILES, QualityGovernor, type Quality } from './quality';
import { buildSurfaces } from './surfaces';

const MAX_BOLTS = 12;
const FOG_DENSITY = 0.016;

export type QualitySetting = 'auto' | Quality;

export interface Pose {
  position: Vector3;
  orientation: Quaternion;
}

/** Babylon scene: the level, the camera and the few moving things. */
export class View {
  readonly engine: Engine;
  private readonly scene: Scene;
  private readonly camera: TargetCamera;
  private readonly materials: Materials;
  private readonly surface: ShaderMaterial;
  private readonly neon: ShaderMaterial;
  private readonly halo: ShaderMaterial;
  private readonly hull: ShaderMaterial;
  private readonly shipMesh: Mesh;
  private readonly boltMeshes: Mesh[] = [];
  private readonly instrumentation: SceneInstrumentation;
  private readonly fog = new Color3();
  private readonly accent = new Color3();
  private readonly governor: QualityGovernor;
  private readonly guess: Quality;
  private setting: QualitySetting = 'auto';
  private post: { dispose(): void } | null = null;
  private postWanted = false;
  private time = 0;
  thirdPerson = false;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly level: Level,
  ) {
    // Antialiasing here serves the profiles without post-processing.
    this.engine = new Engine(canvas, true, { powerPreference: 'high-performance' });
    this.guess = matchMedia('(pointer: coarse)').matches ? 'medium' : 'high';
    this.governor = new QualityGovernor(this.guess);
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0, 0, 0, 1);
    this.scene.skipPointerMovePicking = true;

    this.camera = new TargetCamera('camera', Vector3.Zero(), this.scene);
    this.camera.minZ = 0.1;
    this.camera.maxZ = 400;
    this.camera.fov = 0.9;
    this.camera.rotationQuaternion = Quaternion.Identity();
    this.camera.updateUpVectorFromRotation = true;

    this.materials = new Materials(this.scene);
    const small = matchMedia('(pointer: coarse)').matches;
    const maps = buildSurfaces(small ? 256 : 512);
    this.surface = this.materials.surface(maps, PROFILES[this.guess].anisotropy);
    const glow = { attributes: ['position', 'color', 'along'], uniforms: ['time', 'halo'] };
    this.neon = this.materials.create('glow', glow);
    this.halo = this.materials.create('glow', { ...glow, blend: 'add' });
    this.hull = this.materials.create('hull', {
      attributes: ['position', 'normal', 'color'],
      uniforms: ['accent', 'upDir'],
    });

    const visual = buildLevelVisual(level);
    for (const mesh of [
      surfaceMesh(this.scene, this.surface, visual.surface),
      glowMesh(this.scene, 'neon', this.neon, visual.neon),
      glowMesh(this.scene, 'halo', this.halo, visual.halo),
    ]) {
      mesh.freezeWorldMatrix();
    }

    this.shipMesh = this.buildShip();
    for (let i = 0; i < MAX_BOLTS; i++) this.boltMeshes.push(this.buildBolt(i));
    this.instrumentation = new SceneInstrumentation(this.scene);
    this.applyQuality();
  }

  private moving(name: string, hull: HullMesh): Mesh {
    const mesh = hullMesh(this.scene, name, this.hull, hull);
    mesh.rotationQuaternion = Quaternion.Identity();
    mesh.setEnabled(false);
    return mesh;
  }

  private buildShip(): Mesh {
    const hull = new HullMesh();
    const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
    const nose = v(0, 0, 0.9);
    const top = v(0, 0.22, -0.4);
    const bottom = v(0, -0.15, -0.4);
    const left = v(-0.7, -0.05, -0.55);
    const right = v(0.7, -0.05, -0.55);
    const grey: Rgb = [0.3, 0.33, 0.38];
    hull.tri(nose, top, left, grey);
    hull.tri(nose, right, top, grey);
    hull.tri(nose, left, bottom, grey);
    hull.tri(nose, bottom, right, grey);
    hull.tri(top, bottom, left, [0.1, 0.9, 1], 1);
    hull.tri(top, right, bottom, [1, 0.4, 0.05], 1);
    return this.moving('ship', hull);
  }

  private buildBolt(index: number): Mesh {
    const hull = new HullMesh();
    const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
    const s = 0.05;
    const ring = [v(s, 0, 0), v(0, s, 0), v(-s, 0, 0), v(0, -s, 0)];
    for (let i = 0; i < 4; i++) {
      for (const tip of [v(0, 0, 0.9), v(0, 0, -0.9)]) {
        hull.tri(ring[i]!, ring[(i + 1) % 4]!, tip, [3, 2, 0.6], 1);
      }
    }
    return this.moving(`bolt${index}`, hull);
  }

  render(pose: Pose, bolts: readonly Bolt[], dt: number): void {
    this.time += dt;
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

    this.updateZone(pose.position, dt);
    this.materials.update(this.camera.position, this.fog, FOG_DENSITY, !!this.post);
    this.surface.setVector3('lampPos', pose.position);
    this.surface.setVector3('lampDir', localAxis(pose.orientation, 0, 0, 1));
    this.neon.setFloat('time', this.time);
    this.neon.setFloat('halo', 0);
    this.halo.setFloat('time', this.time);
    this.halo.setFloat('halo', PROFILES[this.quality].halo);
    this.hull.setColor3('accent', this.accent);
    this.hull.setVector3('upDir', Vector3.Up());
    this.scene.render();
    if (this.setting === 'auto' && dt > 0 && this.governor.frame(dt)) this.applyQuality();
  }

  /** Blend fog and accent toward the zone the ship is in. */
  private updateZone(position: Vector3, dt: number): void {
    let best = Infinity;
    let zone = this.level.rings[0]!.zone;
    for (const ring of this.level.rings) {
      const d = Vector3.DistanceSquared(ring.center, position);
      if (d < best) {
        best = d;
        zone = ring.zone;
      }
    }
    const k = this.time === dt ? 1 : 1 - Math.exp(-dt * 1.5);
    Color3.LerpToRef(this.fog, new Color3(...zone.fog), k, this.fog);
    Color3.LerpToRef(this.accent, new Color3(...zone.accent), k, this.accent);
  }

  get quality(): Quality {
    return this.setting === 'auto' ? this.governor.quality : this.setting;
  }

  setQuality(setting: QualitySetting): void {
    if (setting === this.setting) return;
    this.setting = setting;
    this.applyQuality();
  }

  private applyQuality(): void {
    this.postWanted = PROFILES[this.quality].post;
    if (!this.postWanted) {
      this.post?.dispose();
      this.post = null;
    } else if (!this.post) {
      void import('./post').then(({ createPost }) => {
        // The setting may have changed while loading.
        if (this.postWanted && !this.post) this.post = createPost(this.scene, this.camera);
      });
    }
    this.resize();
  }

  resize(): void {
    const scale = this.setting === 'auto' ? this.governor.scale : 1;
    const ratio = Math.min(window.devicePixelRatio || 1, PROFILES[this.quality].maxRatio) * scale;
    this.engine.setHardwareScalingLevel(1 / ratio);
    this.engine.resize();
  }

  get drawCalls(): number {
    return this.instrumentation.drawCallsCounter.current;
  }

  get triangles(): number {
    return Math.round(this.scene.getActiveIndices() / 3);
  }
}
