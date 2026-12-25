import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { mulberry32 } from '../core/rng';
import { WEAPONS, type WeaponKind } from '../sim/config';
import type { GameEvent } from '../sim/events';
import { Pool } from '../sim/pool';
import type { Projectiles } from '../sim/projectiles';
import type { Rgb } from '../world/path';
import { FLASHES, type Materials } from './materials';
import { makeMesh } from './meshes';

const MAX_QUADS = 640;
const SCAR_LIFE = 14;

/** What the 'fx' shader draws in a quad. */
const KIND = { streak: 0, disc: 1, scar: 2, flame: 3, smoke: 4, ring: 5 } as const;

interface Spark {
  position: Vector3;
  velocity: Vector3;
  life: number;
  span: number;
  color: Rgb;
  width: number;
}

interface Flash {
  position: Vector3;
  color: Rgb;
  /** Reach of its light on the walls; 0 = none. */
  range: number;
  life: number;
  span: number;
  size: number;
  kind: number;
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
  /** Relative to the player's engines. */
  size?: number;
  color?: Rgb;
}

/** A soft light drawn for this frame only. */
export interface Glow {
  position: Vector3;
  size: number;
  color: Rgb;
}

interface Look {
  color: Rgb;
  /** Tail length, half width, halo size. 0 length = a round ball. */
  tail: number;
  width: number;
  halo: number;
}

/** Player shots are cool, enemy shots are warm. */
const LOOKS: Record<WeaponKind, Look> = {
  laser: { color: [0.25, 1.2, 2.4], tail: 1.5, width: 0.1, halo: 0.34 },
  scatter: { color: [2.2, 1.7, 0.5], tail: 0.9, width: 0.06, halo: 0.2 },
  rocket: { color: [2.4, 1.2, 0.35], tail: 0, width: 0, halo: 0.3 },
  homing: { color: [2, 0.5, 1.8], tail: 0, width: 0, halo: 0.3 },
  gunnerShot: { color: [2.6, 0.45, 0.12], tail: 0.6, width: 0.2, halo: 0.62 },
  turretShot: { color: [2.6, 0.9, 0.1], tail: 1.3, width: 0.09, halo: 0.34 },
  bossShot: { color: [2.8, 0.35, 0.1], tail: 0.5, width: 0.22, halo: 0.7 },
  bossMissile: { color: [2.8, 0.5, 0.1], tail: 0, width: 0, halo: 0.6 },
  bossNova: { color: [2.6, 0.7, 0.15], tail: 0, width: 0, halo: 0.95 },
};
const FIRE: Rgb = [1, 0.42, 0.1];

/** Drawn as a model with a flame; see actors.ts. */
export const isMissile = (w: WeaponKind) => w === 'rocket' || w === 'homing' || w === 'bossMissile';

const make = () => new Vector3();

/** All shots, sparks, flashes, scorch marks, smoke and exhaust: one mesh, one draw call. */
export class Fx {
  private readonly mesh: Mesh;
  private readonly position = new Float32Array(MAX_QUADS * 12);
  private readonly color = new Float32Array(MAX_QUADS * 16);
  private readonly shape = new Float32Array(MAX_QUADS * 12);
  private readonly sparks = new Pool<Spark>(200, () => ({
    position: make(),
    velocity: make(),
    life: 0,
    span: 1,
    color: FIRE,
    width: 0.02,
  }));
  private readonly flashes = new Pool<Flash>(90, () => ({
    position: make(),
    color: FIRE,
    range: 0,
    life: 0,
    span: 1,
    size: 1,
    kind: KIND.disc,
  }));
  private readonly scars = new Pool<Scar>(28, () => ({
    position: make(),
    u: make(),
    v: make(),
    age: 0,
  }));
  private readonly rng = mulberry32(9);
  private readonly corners = [make(), make(), make(), make()] as const;
  private readonly side = make();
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
    const uv = [-1, -1, 1, -1, 1, 1, -1, 1];
    for (let i = 0; i < MAX_QUADS * 4; i++) {
      this.shape[i * 3] = uv[(i % 4) * 2]!;
      this.shape[i * 3 + 1] = uv[(i % 4) * 2 + 1]!;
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

  clear(): void {
    this.sparks.clear();
    this.flashes.clear();
    this.scars.clear();
  }

  handle(e: GameEvent): void {
    switch (e.type) {
      case 'fire': {
        const { color, halo } = LOOKS[e.weapon];
        this.flash(e.position, dim(color, 0.5), 0.09, 0.3 + halo, 8);
        break;
      }
      case 'wallHit':
        this.wallHit(e.position, e.normal, e.weapon);
        break;
      case 'hit':
        this.flash(e.position, e.armored ? [0.5, 0.7, 1] : FIRE, 0.14, 0.8, 7);
        this.burst(e.position, e.armored ? 4 : 8, 8, e.armored ? [1, 1.4, 2] : [2, 0.9, 0.3]);
        break;
      case 'explosion':
        this.explosion(e.position, e.size);
        break;
      case 'pickup':
        this.flash(e.position, [0.5, 1, 1.2], 0.35, 2, 9, KIND.ring);
        break;
    }
  }

  private flash(
    position: Vector3,
    color: Rgb,
    span: number,
    size: number,
    range = 0,
    kind: number = KIND.disc,
  ): void {
    const f = this.flashes.take();
    if (!f) return;
    f.position.copyFrom(position);
    f.color = color;
    f.life = f.span = span;
    f.size = size;
    f.range = range;
    f.kind = kind;
  }

  private burst(at: Vector3, count: number, speed: number, color: Rgb, along?: Vector3): void {
    const random = () => this.rng() * 2 - 1;
    for (let i = 0; i < count; i++) {
      const s = this.sparks.take();
      if (!s) return;
      s.position.copyFrom(at);
      s.velocity.set(random(), random(), random()).normalize();
      if (along) s.velocity.addInPlace(along.scale(1.1)).normalize();
      s.velocity.scaleInPlace(speed * (0.3 + this.rng()));
      s.life = s.span = 0.25 + this.rng() * 0.45;
      s.color = color;
      s.width = 0.02 + speed * 0.001;
    }
  }

  private wallHit(position: Vector3, normal: Vector3, weapon: WeaponKind): void {
    const { color } = LOOKS[weapon];
    const at = position.add(normal.scale(0.15));
    this.flash(at, dim(color, 0.45), 0.2, 0.9, 8);
    this.burst(at, 7, 9, color, normal);
    const u = Math.abs(normal.y) < 0.9 ? Vector3.Cross(Vector3.Up(), normal) : new Vector3(1, 0, 0);
    u.subtractInPlace(normal.scale(Vector3.Dot(u, normal))).normalize();
    const w = Vector3.Cross(normal, u);
    const spin = this.rng() * Math.PI * 2;
    const a = u.scale(Math.cos(spin)).addInPlace(w.scale(Math.sin(spin)));
    if (this.scars.count === this.scars.capacity) this.scars.remove(this.oldestScar());
    const scar = this.scars.take()!;
    const size = isMissile(weapon) ? 1.3 : 0.42;
    position.addToRef(normal.scale(0.05 + this.rng() * 0.01), scar.position);
    scar.u.copyFrom(a).scaleInPlace(size);
    scar.v.copyFrom(Vector3.Cross(normal, a)).scaleInPlace(size);
    scar.age = 0;
  }

  private oldestScar(): number {
    let best = 0;
    for (let i = 1; i < this.scars.count; i++) {
      if (this.scars.at(i).age > this.scars.at(best).age) best = i;
    }
    return best;
  }

  private explosion(at: Vector3, size: number): void {
    const n = Math.min(9, 3 + Math.round(size * 0.8));
    this.flash(at, [0.55, 0.32, 0.14], 0.28, size * 0.75, 8 + size * 2.5);
    this.flash(at, [0.9, 0.5, 0.25], 0.4, size * 1.3, 0, KIND.ring);
    for (let i = 0; i < n; i++) {
      const off = new Vector3(this.rng() - 0.5, this.rng() - 0.5, this.rng() - 0.5);
      const p = at.add(off.scaleInPlace(size * 0.9));
      this.flash(p, FIRE, 0.35 + this.rng() * 0.35, size * (0.35 + this.rng() * 0.3));
      if (i % 2)
        this.flash(p, [0.05, 0.045, 0.045], 0.9 + this.rng() * 0.6, size * 0.55, 0, KIND.smoke);
    }
    this.burst(at, Math.min(40, 10 + Math.round(size * 4)), 6 + size * 2.2, [2.2, 1, 0.3]);
  }

  /** Write `corners` as one quad. */
  private quad(r: number, g: number, b: number, alpha: number, kind: number): void {
    if (this.count >= MAX_QUADS) return;
    const { position, color, shape, corners } = this;
    let k = this.count++ * 4;
    for (let i = 0; i < 4; i++, k++) {
      const p = corners[i]!;
      position[k * 3] = p.x;
      position[k * 3 + 1] = p.y;
      position[k * 3 + 2] = p.z;
      color[k * 4] = r;
      color[k * 4 + 1] = g;
      color[k * 4 + 2] = b;
      color[k * 4 + 3] = alpha;
      shape[k * 3 + 2] = kind;
    }
  }

  /** Camera-facing ribbon from `from - dir * back` to `from + dir * ahead`. */
  private ribbon(
    from: Vector3,
    dir: Vector3,
    back: number,
    ahead: number,
    width: number,
    eye: Vector3,
    kind: number,
    r: number,
    g: number,
    b: number,
  ): void {
    const { side } = this;
    const ex = eye.x - from.x;
    const ey = eye.y - from.y;
    const ez = eye.z - from.z;
    side.set(dir.y * ez - dir.z * ey, dir.z * ex - dir.x * ez, dir.x * ey - dir.y * ex);
    const length = side.length();
    if (length < 1e-5) return;
    side.scaleInPlace(width / length);
    const [p0, p1, p2, p3] = this.corners;
    const put = (p: Vector3, along: number, across: number) =>
      p.set(
        from.x + dir.x * along + side.x * across,
        from.y + dir.y * along + side.y * across,
        from.z + dir.z * along + side.z * across,
      );
    put(p0, -back, -1);
    put(p1, -back, 1);
    put(p2, ahead, 1);
    put(p3, ahead, -1);
    this.quad(r, g, b, 0, kind);
  }

  private disc(
    p: Vector3,
    size: number,
    right: Vector3,
    up: Vector3,
    kind: number,
    r: number,
    g: number,
    b: number,
    alpha = 0,
  ): void {
    const put = (c: Vector3, x: number, y: number) =>
      c.set(
        p.x + (right.x * x + up.x * y) * size,
        p.y + (right.y * x + up.y * y) * size,
        p.z + (right.z * x + up.z * y) * size,
      );
    const [p0, p1, p2, p3] = this.corners;
    put(p0, -1, -1);
    put(p1, 1, -1);
    put(p2, 1, 1);
    put(p3, -1, 1);
    this.quad(r, g, b, alpha, kind);
  }

  /** Arrow tip pointing along `dir`, for the escape route. */
  private arrow(p: Vector3, dir: Vector3, eye: Vector3, power: number): void {
    const flat = Vector3.Cross(Math.abs(dir.y) < 0.9 ? Vector3.Up() : Vector3.Right(), dir);
    flat.normalize();
    for (const s of [-1, 1]) {
      const arm = dir.scale(-0.8).addInPlace(flat.scale(s)).normalize();
      this.ribbon(p, arm, 0, 1.5, 0.13, eye, KIND.streak, 0.1 * power, 2 * power, 0.9 * power);
    }
  }

  update(
    dt: number,
    time: number,
    eye: Vector3,
    right: Vector3,
    up: Vector3,
    /** Seconds to move shots ahead of the last simulation step (negative). */
    lag: number,
    { pool }: Projectiles,
    flames: readonly Flame[],
    glows: readonly Glow[],
    arrows: readonly { position: Vector3; direction: Vector3 }[],
  ): void {
    this.count = 0;
    const { scars, sparks, flashes } = this;
    // Things that cover come first, light goes on top.
    for (let i = scars.count - 1; i >= 0; i--) {
      const s = scars.at(i);
      s.age += dt;
      const fade = Math.min(1, (SCAR_LIFE - s.age) / 3);
      if (fade <= 0) {
        scars.remove(i);
        continue;
      }
      const { position: p, u, v } = s;
      const heat = Math.exp(-s.age * 1.6) * 3;
      const [p0, p1, p2, p3] = this.corners;
      p.subtractToRef(u, p0).subtractInPlace(v);
      p.addToRef(u, p1).subtractInPlace(v);
      p.addToRef(u, p2).addInPlace(v);
      p.subtractToRef(u, p3).addInPlace(v);
      this.quad(heat, heat * 0.35, heat * 0.06, fade, KIND.scar);
    }
    for (let i = flashes.count - 1; i >= 0; i--) {
      const f = flashes.at(i);
      const k = f.life / f.span;
      const [r, g, b] = f.color;
      if (f.kind === KIND.smoke) {
        f.position.y += dt * 0.5;
        const size = f.size * (1.6 - 0.7 * k);
        this.disc(f.position, size, right, up, KIND.smoke, r, g, b, Math.min(1, k * 1.4) * 0.55);
      } else if (f.kind === KIND.ring) {
        this.disc(
          f.position,
          f.size * (1.4 - k),
          right,
          up,
          KIND.ring,
          r * k * 2,
          g * k * 2,
          b * k * 2,
        );
      } else {
        const p = 2.4 * k;
        this.disc(f.position, f.size * (1.3 - 0.5 * k), right, up, KIND.disc, r * p, g * p, b * p);
      }
      f.life -= dt;
      if (f.life <= 0) flashes.remove(i);
    }
    const at = Vector3.Zero();
    const dir = Vector3.Zero();
    for (let i = 0; i < pool.count; i++) {
      const p = pool.at(i);
      const { color, tail, width, halo } = LOOKS[p.weapon];
      p.velocity.scaleToRef(1 / WEAPONS[p.weapon].speed, dir);
      p.position.addToRef(p.velocity.scale(lag), at);
      const [r, g, b] = color;
      if (tail > 0) this.ribbon(at, dir, tail, 0.5, width, eye, KIND.streak, r, g, b);
      else if (!isMissile(p.weapon)) {
        this.disc(at, halo * 0.45, right, up, KIND.disc, r * 1.5, g * 1.5, b * 1.5);
      }
      this.disc(at, halo, right, up, KIND.disc, r * 0.35, g * 0.35, b * 0.35);
    }
    for (let i = sparks.count - 1; i >= 0; i--) {
      const s = sparks.at(i);
      s.life -= dt;
      if (s.life <= 0) {
        sparks.remove(i);
        continue;
      }
      s.velocity.scaleInPlace(Math.exp(-dt * 2.5));
      s.position.addInPlace(s.velocity.scaleToRef(dt, at));
      const k = s.life / s.span;
      const [r, g, b] = s.color;
      this.ribbon(
        s.position,
        s.velocity,
        0.045,
        0,
        s.width,
        eye,
        KIND.streak,
        r * k,
        g * k * k,
        b * k * k,
      );
    }
    for (const f of flames) {
      const flicker = 0.9 + this.rng() * 0.2;
      const size = f.size ?? 1;
      const length = (0.25 + f.power * 1.1) * flicker * size;
      const [r, g, b] = f.color ?? [0.5, 1.5, 2.6];
      this.ribbon(f.position, f.direction, 0, length, 0.13 * size, eye, KIND.flame, r, g, b);
      const halo = (0.2 + 0.12 * f.power) * size;
      this.disc(f.position, halo, right, up, KIND.disc, r * 0.25, g * 0.25, b * 0.25);
    }
    for (const { position, size, color } of glows) {
      this.disc(position, size, right, up, KIND.disc, color[0], color[1], color[2]);
    }
    arrows.forEach(({ position, direction }, i) => {
      if (Vector3.DistanceSquared(position, eye) < 36) return;
      // A wave of light that runs toward the exit.
      const wave = 0.35 + 0.65 * Math.max(0, Math.sin(time * 9 - i * 0.9));
      this.arrow(position, direction, eye, wave);
    });
    // Collapse unused quads left over from the last frame.
    this.position.fill(0, this.count * 12);
    this.mesh.updateVerticesData('position', this.position);
    this.mesh.updateVerticesData('color', this.color);
    this.mesh.updateVerticesData('shape', this.shape);
    this.light(eye, pool);
  }

  /** The brightest things near the camera, as moving lights on the walls. */
  private light(eye: Vector3, shots: Projectiles['pool']): void {
    const { flashPos, flashColor } = this.materials;
    const best: { p: Vector3; range: number; c: Rgb; k: number; score: number }[] = [];
    const offer = (p: Vector3, range: number, c: Rgb, k: number) => {
      const score = (k * range) / (6 + Vector3.Distance(p, eye));
      if (best.length === FLASHES && score <= best[FLASHES - 1]!.score) return;
      best.push({ p, range, c, k, score });
      best.sort((a, b) => b.score - a.score);
      if (best.length > FLASHES) best.pop();
    };
    for (let i = 0; i < this.flashes.count; i++) {
      const f = this.flashes.at(i);
      if (f.range > 0) offer(f.position, f.range, f.color, (14 * f.life) / f.span);
    }
    for (let i = 0; i < shots.count; i++) {
      const s = shots.at(i);
      offer(s.position, 6, LOOKS[s.weapon].color, 1.2);
    }
    for (let i = 0; i < FLASHES; i++) {
      const l = best[i];
      flashPos[i * 4] = l?.p.x ?? 0;
      flashPos[i * 4 + 1] = l?.p.y ?? 0;
      flashPos[i * 4 + 2] = l?.p.z ?? 0;
      flashPos[i * 4 + 3] = l?.range ?? 0.01;
      for (let c = 0; c < 3; c++) flashColor[i * 3 + c] = l ? l.c[c]! * l.k : 0;
    }
  }
}

function dim(c: Rgb, k: number): Rgb {
  return [c[0] * k, c[1] * k, c[2] * k];
}
