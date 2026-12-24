import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { mulberry32 } from '../core/rng';
import type { Bolt, Impact } from '../sim/bolts';
import type { Rgb } from '../world/path';
import { FLASHES, type Materials } from './materials';
import { makeMesh } from './meshes';

const MAX_QUADS = 160;
const MAX_SPARKS = 90;
const MAX_SCARS = 24;
const SCAR_LIFE = 14;

/** What the 'fx' shader draws in a quad. */
const KIND = { streak: 0, disc: 1, scar: 2, flame: 3 } as const;

interface Spark {
  position: Vector3;
  velocity: Vector3;
  life: number;
  span: number;
  color: Rgb;
}

interface Flash {
  position: Vector3;
  color: Rgb;
  range: number;
  life: number;
  span: number;
  size: number;
}

interface Scar {
  position: Vector3;
  u: Vector3;
  v: Vector3;
  age: number;
}

export interface Flame {
  position: Vector3;
  direction: Vector3;
  power: number;
}

const BOLT: Rgb = [1, 0.45, 0.1];

/** Bolts, sparks, flashes, scorch marks and exhaust: one mesh, one draw call. */
export class Fx {
  private readonly mesh: Mesh;
  private readonly position = new Float32Array(MAX_QUADS * 12);
  private readonly color = new Float32Array(MAX_QUADS * 16);
  private readonly shape = new Float32Array(MAX_QUADS * 12);
  private readonly sparks: Spark[] = [];
  private readonly flashes: Flash[] = [];
  private readonly scars: Scar[] = [];
  private readonly rng = mulberry32(9);
  private count = 0;

  constructor(
    scene: Scene,
    private readonly materials: Materials,
  ) {
    const material = materials.create('fx', {
      attributes: ['position', 'color', 'shape'],
      blend: 'premultiplied',
    });
    const indices: number[] = [];
    for (let i = 0; i < MAX_QUADS; i++) {
      const k = i * 4;
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    this.mesh = makeMesh(
      scene,
      'fx',
      material,
      { position: [this.position, 3], color: [this.color, 4], shape: [this.shape, 3] },
      indices,
      true,
    );
    this.mesh.alwaysSelectAsActiveMesh = true;
  }

  muzzle(position: Vector3): void {
    this.flashes.push({ position, color: BOLT, range: 9, life: 0.09, span: 0.09, size: 0.35 });
  }

  impact({ position, normal }: Impact): void {
    const at = position.add(normal.scale(0.15));
    this.flashes.push({ position: at, color: BOLT, range: 10, life: 0.22, span: 0.22, size: 1.1 });
    const u = Math.abs(normal.y) < 0.9 ? Vector3.Cross(Vector3.Up(), normal) : new Vector3(1, 0, 0);
    u.subtractInPlace(normal.scale(Vector3.Dot(u, normal))).normalize();
    const w = Vector3.Cross(normal, u);
    const spin = this.rng() * Math.PI * 2;
    const a = u.scale(Math.cos(spin)).addInPlace(w.scale(Math.sin(spin)));
    this.scars.push({
      position: position.add(normal.scale(0.05 + this.rng() * 0.01)),
      u: a.scale(0.45),
      v: Vector3.Cross(normal, a).scaleInPlace(0.45),
      age: 0,
    });
    if (this.scars.length > MAX_SCARS) this.scars.shift();
    for (let i = 0; i < 12 && this.sparks.length < MAX_SPARKS; i++) {
      const random = () => this.rng() * 2 - 1;
      const dir = new Vector3(random(), random(), random()).normalize();
      dir.addInPlace(normal.scale(1.1)).normalize();
      const span = 0.25 + this.rng() * 0.45;
      this.sparks.push({
        position: at.clone(),
        velocity: dir.scale(3 + this.rng() * 9),
        life: span,
        span,
        color: [1.6, 0.7 + this.rng() * 0.4, 0.2],
      });
    }
  }

  private quad(
    corners: readonly [Vector3, Vector3, Vector3, Vector3],
    color: Rgb,
    alpha: number,
    kind: number,
  ): void {
    if (this.count >= MAX_QUADS) return;
    const k = this.count++ * 4;
    const uv = [-1, -1, 1, -1, 1, 1, -1, 1];
    for (let i = 0; i < 4; i++) {
      const p = corners[i]!;
      this.position.set([p.x, p.y, p.z], (k + i) * 3);
      this.color.set([...color, alpha], (k + i) * 4);
      this.shape.set([uv[i * 2]!, uv[i * 2 + 1]!, kind], (k + i) * 3);
    }
  }

  /** Camera-facing ribbon from `a` to `b`. */
  private ribbon(
    a: Vector3,
    b: Vector3,
    width: number,
    eye: Vector3,
    color: Rgb,
    kind: number,
  ): void {
    const side = Vector3.Cross(b.subtract(a), eye.subtract(a));
    const len = side.length();
    if (len < 1e-5) return;
    side.scaleInPlace(width / len);
    this.quad([a.subtract(side), a.add(side), b.add(side), b.subtract(side)], color, 0, kind);
  }

  private disc(p: Vector3, size: number, right: Vector3, up: Vector3, color: Rgb): void {
    const r = right.scale(size);
    const u = up.scale(size);
    this.quad(
      [p.subtract(r).subtract(u), p.add(r).subtract(u), p.add(r).add(u), p.subtract(r).add(u)],
      color,
      0,
      KIND.disc,
    );
  }

  update(
    dt: number,
    eye: Vector3,
    right: Vector3,
    up: Vector3,
    bolts: readonly Bolt[],
    flames: readonly Flame[],
  ): void {
    this.count = 0;
    for (const s of this.scars) {
      s.age += dt;
      const fade = Math.min(1, (SCAR_LIFE - s.age) / 3);
      if (fade <= 0) continue;
      const { position: p, u, v } = s;
      const heat = Math.exp(-s.age * 1.6) * 3;
      this.quad(
        [p.subtract(u).subtract(v), p.add(u).subtract(v), p.add(u).add(v), p.subtract(u).add(v)],
        [heat, heat * 0.35, heat * 0.06],
        fade,
        KIND.scar,
      );
    }
    for (const b of bolts) {
      const dir = b.velocity.normalizeToNew();
      this.ribbon(
        b.position.subtract(dir.scale(1.3)),
        b.position.add(dir.scale(0.5)),
        0.11,
        eye,
        [2.6, 1.1, 0.25],
        KIND.streak,
      );
      this.disc(b.position, 0.32, right, up, [0.7, 0.28, 0.05]);
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]!;
      s.life -= dt;
      if (s.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.velocity.scaleInPlace(Math.exp(-dt * 2.5));
      s.position.addInPlace(s.velocity.scale(dt));
      const k = s.life / s.span;
      const tail = s.position.subtract(s.velocity.scale(0.045));
      const c: Rgb = [s.color[0] * k, s.color[1] * k * k, s.color[2] * k * k];
      this.ribbon(tail, s.position, 0.018, eye, c, KIND.streak);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]!;
      const k = f.life / f.span;
      const c: Rgb = [f.color[0] * 2.4 * k, f.color[1] * 2.4 * k, f.color[2] * 2.4 * k];
      this.disc(f.position, f.size * (1.3 - 0.5 * k), right, up, c);
      f.life -= dt;
      if (f.life <= 0) this.flashes.splice(i, 1);
    }
    for (const f of flames) {
      const flicker = 0.9 + this.rng() * 0.2;
      const end = f.position.add(f.direction.scale((0.25 + f.power * 1.1) * flicker));
      this.ribbon(f.position, end, 0.13, eye, [0.5, 1.5, 2.6], KIND.flame);
      this.disc(f.position, 0.2 + 0.12 * f.power, right, up, [0.1, 0.4, 0.7]);
    }
    // Collapse unused quads left over from the last frame.
    this.position.fill(0, this.count * 12);
    this.mesh.updateVerticesData('position', this.position);
    this.mesh.updateVerticesData('color', this.color);
    this.mesh.updateVerticesData('shape', this.shape);
    this.light(bolts);
  }

  /** Newest flashes first, then bolts in flight, as moving lights on the walls. */
  private light(bolts: readonly Bolt[]): void {
    const { flashPos, flashColor } = this.materials;
    const lights = [
      ...this.flashes
        .slice(-FLASHES)
        .map((f) => ({ p: f.position, range: f.range, c: f.color, k: (9 * f.life) / f.span })),
      ...bolts.map((b) => ({ p: b.position, range: 6, c: BOLT, k: 3 })),
    ];
    for (let i = 0; i < FLASHES; i++) {
      const l = lights[i];
      flashPos.splice(i * 4, 4, l?.p.x ?? 0, l?.p.y ?? 0, l?.p.z ?? 0, l?.range ?? 0.01);
      const k = l?.k ?? 0;
      flashColor.splice(i * 3, 3, ...(l ? l.c.map((v) => v * k) : [0, 0, 0]));
    }
  }
}
