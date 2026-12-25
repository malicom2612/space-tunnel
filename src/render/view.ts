import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import type { BoundingSphere } from '@babylonjs/core/Culling/boundingSphere';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { raycast } from '../sim/collision';
import { mulberry32 } from '../core/rng';
import { SIM_DT } from '../core/loop';
import type { GameEvent } from '../sim/events';
import type { Game } from '../sim/game';
import { lookRotation } from '../sim/orient';
import { localAxis, type Ship } from '../sim/ship';
import { TUNING } from '../sim/tuning';
import { buildLevelVisual } from '../world/levelVisual';
import type { Zone } from '../world/path';
import type { Level } from '../world/station';
import { Actors } from './actors';
import { Dust } from './dust';
import { Fx } from './fx';
import type { HullMesh } from './hull';
import { Materials } from './materials';
import { glowMesh, hullMesh, makeMesh, surfaceMesh } from './meshes';
import { PROFILES, QualityGovernor, type Quality } from './quality';
import { buildCockpit, buildFan, buildShipHull, ENGINES } from './shipModel';
import { buildSurfaces } from './surfaces';

const BASE_FOV = 0.9;
const FOG_DENSITY = 0.016;

/** Beyond this the fog hides everything. */
const DRAW_DISTANCE = 110;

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
  private readonly hulls: ShaderMaterial[];
  private readonly shipMesh: Mesh;
  private readonly cockpit: Mesh;
  private readonly chunks: { meshes: Mesh[]; sphere: BoundingSphere }[];
  private readonly fans: { mesh: Mesh; facing: Quaternion }[];
  private readonly fx: Fx;
  private readonly dust: Dust;
  private readonly sway = new Vector3();
  private bank = 0;
  private readonly actors: Actors;
  private shake = 0;
  private readonly rng = mulberry32(77);
  private rumbleIn = 1;
  private readonly arrows: { position: Vector3; direction: Vector3 }[] = [];
  private arrowsIn = 0;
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
  /** The zone the ship is in. */
  zone: Zone;
  /** Camera bank, sway and speed zoom. Off for players who get motion sick. */
  motion = true;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly level: Level,
  ) {
    // Antialiasing here serves the profiles without post-processing.
    this.engine = new Engine(canvas, true, { powerPreference: 'high-performance' });
    this.zone = level.rings[0]!.zone;
    this.guess = matchMedia('(pointer: coarse)').matches ? 'medium' : 'high';
    this.governor = new QualityGovernor(this.guess);
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0, 0, 0, 1);
    this.scene.skipPointerMovePicking = true;

    this.camera = new TargetCamera('camera', Vector3.Zero(), this.scene);
    this.camera.minZ = 0.1;
    this.camera.maxZ = 400;
    this.camera.fov = BASE_FOV;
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

    const space = this.materials.create('space', { attributes: ['position'] });

    const visual = buildLevelVisual(level);
    this.chunks = visual.chunks.map((chunk) => {
      const meshes = [
        surfaceMesh(this.scene, this.surface, chunk.surface),
        glowMesh(this.scene, 'neon', this.neon, chunk.neon),
        glowMesh(this.scene, 'halo', this.halo, chunk.halo),
      ];
      if (chunk.windows.positions.length > 0) {
        const channels = { position: [chunk.windows.positions, 3] as [number[], number] };
        meshes.push(makeMesh(this.scene, 'windows', space, channels));
      }
      for (const mesh of meshes) mesh.freezeWorldMatrix();
      return { meshes, sphere: meshes[0]!.getBoundingInfo().boundingSphere };
    });

    this.fans = visual.fans.map((fan) => {
      const mesh = this.moving('fan', buildFan());
      mesh.position.copyFrom(fan.center);
      mesh.scaling.set(fan.radius, fan.radius, 1);
      mesh.setEnabled(true);
      return { mesh, facing: lookRotation(fan.axis, fan.up) };
    });
    this.shipMesh = this.moving('ship', buildShipHull());
    this.cockpit = this.moving('cockpit', buildCockpit());
    // Drawn over the level, so walls never poke through the canopy.
    this.cockpit.renderingGroupId = 1;
    this.dust = new Dust(this.scene, this.materials);
    const instanced = this.materials.create('hull', {
      attributes: ['position', 'normal', 'color', 'tint'],
      uniforms: ['accent', 'upDir'],
    });
    this.hulls = [this.hull, instanced];
    this.actors = new Actors(this.scene, instanced);
    this.fx = new Fx(this.scene, this.materials);
    this.instrumentation = new SceneInstrumentation(this.scene);
    this.applyQuality();
  }

  private moving(name: string, hull: HullMesh): Mesh {
    const mesh = hullMesh(this.scene, name, this.hull, hull);
    mesh.rotationQuaternion = Quaternion.Identity();
    mesh.setEnabled(false);
    return mesh;
  }

  /** Show something that happened. */
  handle(e: GameEvent): void {
    this.fx.handle(e);
    if (e.type === 'hurt') this.shake = Math.min(1, this.shake + e.amount * 0.035);
    if (e.type === 'explosion') {
      const d = Vector3.Distance(e.position, this.camera.position);
      this.shake = Math.min(1, this.shake + (e.size * 0.35) / (3 + d));
    }
    if (e.type === 'respawn') this.shake = 0;
  }

  /** Forget all effects, for a new game. */
  reset(): void {
    this.fx.clear();
    this.shake = 0;
    this.arrows.length = 0;
  }

  /**
   * `dt` is 0 while the game is paused, which freezes all effects. `alpha` is how far
   * this frame lies between the last two simulation steps.
   */
  render(pose: Pose, game: Game, alpha: number, dt: number): void {
    this.time += dt;
    const { ship } = game;
    const lag = (alpha - 1) * SIM_DT;
    const camera = this.camera;
    const right = localAxis(pose.orientation, 1, 0, 0);
    const up = localAxis(pose.orientation, 0, 1, 0);
    const forward = localAxis(pose.orientation, 0, 0, 1);
    const speed = ship.velocity.length() / TUNING.maxSpeed;
    const strafe = Vector3.Dot(ship.velocity, right) / TUNING.maxSpeed;
    const thrust = Math.max(0, Vector3.Dot(ship.velocity, forward) / TUNING.maxSpeed);

    // Lean into turns. Rolling about the view axis never moves the aim point.
    const follow = 1 - Math.exp(-dt * 6);
    const turn = this.turnRate(ship);
    const lean = this.motion ? Math.max(-0.16, Math.min(0.16, turn.x * 0.05 + strafe * 0.07)) : 0;
    this.bank += (lean - this.bank) * follow;
    camera.fov += (BASE_FOV + (this.motion ? 0.14 * speed * speed : 0) - camera.fov) * follow;
    const bank = Quaternion.RotationAxis(Vector3.Forward(), -this.bank);
    pose.orientation.multiplyToRef(bank, camera.rotationQuaternion!);
    camera.position.copyFrom(pose.position);

    this.shipMesh.setEnabled(this.thirdPerson);
    this.cockpit.setEnabled(!this.thirdPerson);
    this.actors.update(game, pose.position, this.time, lag);
    const { flames, glows } = this.actors;
    if (this.thirdPerson) {
      this.shipMesh.position.copyFrom(pose.position);
      const roll = Quaternion.RotationAxis(Vector3.Forward(), -this.bank * 2.5);
      const pitch = Quaternion.RotationAxis(Vector3.Right(), -turn.y * 0.08);
      pose.orientation.multiply(roll).multiplyToRef(pitch, this.shipMesh.rotationQuaternion!);
      const back = localAxis(this.shipMesh.rotationQuaternion!, 0, 0, -1);
      for (const e of ENGINES) {
        const at = localAxis(this.shipMesh.rotationQuaternion!, e.x, e.y, e.z);
        flames.push({ position: at.addInPlace(pose.position), direction: back, power: thrust });
      }
      // Chase camera, pulled in so it never ends up behind a wall.
      const offset = localAxis(pose.orientation, 0, 1.15, -3.8);
      const length = offset.length();
      const dir = offset.scale(1 / length);
      const hit = raycast(this.level.walls, pose.position, dir, length + 0.3);
      const reach = hit === null ? length : Math.max(0, hit - 0.3);
      camera.position.addInPlace(dir.scale(reach));
    } else {
      this.placeCockpit(turn, strafe, speed, follow);
    }

    const spin = Quaternion.RotationAxis(Vector3.Forward(), this.time * 2.2);
    for (const f of this.fans) f.facing.multiplyToRef(spin, f.mesh.rotationQuaternion!);

    this.shaking(dt);
    this.escape(game, forward, dt);
    this.fx.update(
      dt,
      this.time,
      camera.position,
      right,
      up,
      lag,
      game.projectiles,
      flames,
      glows,
      this.arrows,
    );
    this.dust.update(ship.velocity, this.accent);

    for (const { meshes, sphere } of this.chunks) {
      const near =
        Vector3.Distance(sphere.centerWorld, camera.position) < DRAW_DISTANCE + sphere.radiusWorld;
      for (const mesh of meshes) mesh.setEnabled(near);
    }
    this.updateZone(pose.position, dt);
    this.materials.update(camera.position, this.fog, FOG_DENSITY, !!this.post);
    this.surface.setVector3('lampPos', pose.position);
    this.surface.setVector3('lampDir', forward);
    this.neon.setFloat('time', this.time);
    this.neon.setFloat('halo', 0);
    this.halo.setFloat('time', this.time);
    this.halo.setFloat('halo', PROFILES[this.quality].halo);
    for (const m of this.hulls) {
      m.setColor3('accent', this.accent);
      m.setVector3('upDir', Vector3.Up());
    }
    this.scene.render();
    if (this.setting === 'auto' && dt > 0 && this.governor.frame(dt)) this.applyQuality();
  }

  /** Rolls the picture only, so the aim point stays put. */
  private shaking(dt: number): void {
    this.shake *= Math.exp(-dt * 3.5);
    if (!this.motion || this.shake < 0.01) return;
    const amount = this.shake * this.shake;
    const roll = Quaternion.RotationAxis(
      Vector3.Forward(),
      Math.sin(this.time * 53) * 0.035 * amount,
    );
    this.camera.rotationQuaternion!.multiplyInPlace(roll);
    const jolt = localAxis(
      this.camera.rotationQuaternion!,
      Math.sin(this.time * 71) * 0.12 * amount,
      Math.sin(this.time * 59) * 0.12 * amount,
      0,
    );
    this.camera.position.addInPlace(jolt);
  }

  /** The way out: arrows along the route, and blasts in the walls around the ship. */
  private escape(game: Game, forward: Vector3, dt: number): void {
    if (game.stage !== 'escape') {
      this.arrows.length = 0;
      return;
    }
    this.arrowsIn -= dt;
    if (this.arrowsIn <= 0) {
      this.arrowsIn = 0.3;
      this.arrows.length = 0;
      const route = game.route();
      for (let i = 0; i + 1 < route.length && this.arrows.length < 16; i++) {
        const direction = route[i + 1]!.subtract(route[i]!);
        const length = direction.length();
        if (length < 0.5) continue;
        direction.scaleInPlace(1 / length);
        // Below the flight line, so they do not hide what is ahead.
        const down = Vector3.Down().addInPlace(direction.scale(direction.y));
        const position = route[i]!.add(down.scaleInPlace(2.2));
        this.arrows.push({ position, direction });
      }
    }
    this.rumbleIn -= dt;
    if (this.rumbleIn <= 0 && dt > 0) {
      this.rumbleIn = 0.5 + this.rng() * 0.9;
      const off = new Vector3(this.rng() - 0.5, this.rng() - 0.5, this.rng() - 0.5).normalize();
      const dir = off.addInPlace(forward.scale(0.8)).normalize();
      const from = game.ship.position;
      const hit = raycast(this.level.walls, from, dir, 30);
      if (hit !== null) {
        const position = from.add(dir.scale(hit - 0.4));
        this.handle({ type: 'explosion', position, size: 2 + this.rng() * 2 });
      }
    }
  }

  /** Where a point appears on the screen, in CSS pixels. Null when behind the camera. */
  project(p: Vector3): { x: number; y: number } | null {
    const engine = this.engine;
    const at = Vector3.TransformCoordinates(p, this.scene.getTransformMatrix());
    const local = p.subtract(this.camera.position);
    if (Vector3.Dot(local, localAxis(this.camera.rotationQuaternion!, 0, 0, 1)) <= 0) return null;
    const canvas = engine.getRenderingCanvas()!;
    return {
      x: (at.x * 0.5 + 0.5) * canvas.clientWidth,
      y: (0.5 - at.y * 0.5) * canvas.clientHeight,
    };
  }

  /** Smoothed turn rate (x = right, y = up), including mouse and touch look. */
  private turnRate(ship: Ship): { x: number; y: number } {
    const look = TUNING.lookSmoothing > 0 ? 1 / TUNING.lookSmoothing : 0;
    const clamp = (v: number) => Math.max(-3, Math.min(3, v));
    return {
      x: clamp(ship.yawRate + ship.pendingYaw * look),
      y: clamp(ship.pitchRate + ship.pendingPitch * look),
    };
  }

  /** The canopy lags a little behind the view, like a head moving in a seat. */
  private placeCockpit(
    turn: { x: number; y: number },
    strafe: number,
    speed: number,
    follow: number,
  ): void {
    const camera = this.camera;
    const amount = this.motion ? 1 : 0;
    const shake = amount * speed * speed * 0.0012;
    this.sway.x += ((-turn.x * 0.012 - strafe * 0.02) * amount - this.sway.x) * follow;
    this.sway.y += (-turn.y * 0.01 * amount - this.sway.y) * follow;
    const q = camera.rotationQuaternion!;
    const offset = localAxis(
      q,
      this.sway.x + Math.sin(this.time * 61) * shake,
      this.sway.y + Math.sin(this.time * 47) * shake,
      0,
    );
    camera.position.addToRef(offset, this.cockpit.position);
    this.cockpit.rotationQuaternion!.copyFrom(q);
    // Stretch to the screen so the frame hugs its edges at any aspect and zoom.
    const zoom = Math.tan(camera.fov / 2) / Math.tan(BASE_FOV / 2);
    this.cockpit.scaling.set(this.engine.getAspectRatio(camera) * zoom, zoom, 1);
  }

  /** Blend fog and accent toward the zone the ship is in. */
  private updateZone(position: Vector3, dt: number): void {
    let best = Infinity;
    for (const ring of this.level.rings) {
      const d = Vector3.DistanceSquared(ring.center, position);
      if (d < best) {
        best = d;
        this.zone = ring.zone;
      }
    }
    const k = this.accent.r + this.accent.g === 0 ? 1 : 1 - Math.exp(-dt * 1.5);
    Color3.LerpToRef(this.fog, new Color3(...this.zone.fog), k, this.fog);
    Color3.LerpToRef(this.accent, new Color3(...this.zone.accent), k, this.accent);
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
    this.dust.setCount(PROFILES[this.quality].dust);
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
