import { mulberry32, randomRange, type Rng } from '../core/rng';

/**
 * Procedural metal surfaces, painted as height maps and converted to textures.
 * One tile covers TILE x TILE world units and repeats seamlessly.
 */
export const TILE = 4;

export const LAYER = { wall: 0, floor: 1, ceiling: 2, hazard: 3, machine: 4, metal: 5 } as const;
export const LAYER_COUNT = 6;

export interface SurfaceMaps {
  size: number;
  layers: number;
  /** RGB = square root of linear albedo, A = self-lit mask. */
  albedo: Uint8Array;
  /** RG = tangent-space normal, B = crevice shading, A = gloss. */
  detail: Uint8Array;
}

type Tint = readonly [number, number, number];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** One layer being painted. Coordinates are 0..1 across the tile and wrap. */
class Canvas {
  readonly height: Float32Array;
  readonly color: Float32Array;
  readonly gloss: Float32Array;
  readonly glow: Float32Array;

  constructor(
    readonly n: number,
    tint: Tint,
    gloss: number,
  ) {
    this.height = new Float32Array(n * n);
    this.color = new Float32Array(n * n * 3);
    this.gloss = new Float32Array(n * n).fill(gloss);
    this.glow = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) this.color.set(tint, i * 3);
  }

  /** Visit pixels of a wrapped rectangle; `edge` is the distance to its border. */
  private rect(
    x: number,
    y: number,
    w: number,
    h: number,
    paint: (i: number, u: number, v: number, edge: number) => void,
  ): void {
    const n = this.n;
    const x0 = Math.round(x * n);
    const y0 = Math.round(y * n);
    const pw = Math.round(w * n);
    const ph = Math.round(h * n);
    for (let j = 0; j < ph; j++) {
      const row = (((y0 + j) % n) + n) % n;
      for (let i = 0; i < pw; i++) {
        const col = (((x0 + i) % n) + n) % n;
        const edge = (Math.min(i, j, pw - 1 - i, ph - 1 - j) + 0.5) / n;
        paint(row * n + col, (i + 0.5) / pw, (j + 0.5) / ph, edge);
      }
    }
  }

  private tint(i: number, tint: Tint, amount = 1): void {
    for (let k = 0; k < 3; k++) {
      this.color[i * 3 + k] = this.color[i * 3 + k]! * (1 - amount) + tint[k]! * amount;
    }
  }

  /** Raised (or, with a negative height, sunken) bevelled plate. */
  plate(x: number, y: number, w: number, h: number, height: number, tint?: Tint): void {
    this.rect(x, y, w, h, (i, _u, _v, edge) => {
      this.height[i]! += height * clamp01(edge / 0.012);
      if (tint) this.tint(i, tint);
    });
  }

  slats(x: number, y: number, w: number, h: number, count: number, depth: number): void {
    this.rect(x, y, w, h, (i, _u, v, edge) => {
      const k = Math.abs(((v * count) % 1) - 0.5) * 2;
      this.height[i]! -= depth * clamp01(k * 1.6 - 0.3) * clamp01(edge / 0.01);
      this.tint(i, [0.05, 0.055, 0.065], 0.75 * clamp01(k * 1.6 - 0.3));
    });
  }

  rivet(x: number, y: number, r: number): void {
    this.rect(x - r, y - r, r * 2, r * 2, (i, u, v) => {
      const d = Math.hypot(u - 0.5, v - 0.5) * 2;
      if (d < 1) this.height[i]! += 0.6 * Math.sqrt(1 - d * d);
    });
  }

  stripes(x: number, y: number, w: number, h: number, count: number, a: Tint, b: Tint): void {
    this.rect(x, y, w, h, (i, u, v) => {
      const k = (((u * count + (v * h * count) / w) % 1) + 1) % 1;
      this.tint(i, k < 0.5 ? a : b);
    });
  }

  /** Small status light. */
  led(x: number, y: number, w: number, h: number, tint: Tint): void {
    this.rect(x, y, w, h, (i) => {
      this.tint(i, tint);
      this.glow[i] = 1;
    });
  }

  tread(x: number, y: number, w: number, h: number, count: number): void {
    this.rect(x, y, w, h, (i, u, v) => {
      const a = u * count;
      const b = v * count;
      const odd = (Math.floor(a) + Math.floor(b)) % 2 === 0;
      const p = (a % 1) - 0.5;
      const q = (b % 1) - 0.5;
      const along = odd ? p + q : p - q;
      const across = odd ? p - q : p + q;
      const d = Math.hypot(along / 0.55, across / 0.16);
      if (d < 1) this.height[i]! += 0.35 * (1 - d * d);
    });
  }
}

/** Seamless value noise, a few octaves. */
function fbm(n: number, rng: Rng, base: number, octaves: number): Float32Array {
  const out = new Float32Array(n * n);
  let amp = 0.5;
  for (let o = 0, cells = base; o < octaves; o++, cells *= 2, amp /= 2) {
    const grid = Float32Array.from({ length: cells * cells }, () => rng());
    for (let y = 0; y < n; y++) {
      const fy = (y / n) * cells;
      const y0 = Math.floor(fy);
      const ty = (fy - y0) ** 2 * (3 - 2 * (fy - y0));
      const row0 = y0 * cells;
      const row1 = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < n; x++) {
        const fx = (x / n) * cells;
        const x0 = Math.floor(fx);
        const x1 = (x0 + 1) % cells;
        const tx = (fx - x0) ** 2 * (3 - 2 * (fx - x0));
        const top = grid[row0 + x0]! * (1 - tx) + grid[row0 + x1]! * tx;
        const bottom = grid[row1 + x0]! * (1 - tx) + grid[row1 + x1]! * tx;
        out[y * n + x]! += amp * (top * (1 - ty) + bottom * ty);
      }
    }
  }
  return out;
}

const STEEL: Tint = [0.2, 0.215, 0.24];
const DARK: Tint = [0.1, 0.108, 0.125];
const LIGHT: Tint = [0.3, 0.315, 0.34];
const BLACK: Tint = [0.03, 0.032, 0.038];
const AMBER: Tint = [0.75, 0.38, 0.03];

const shade = (t: Tint, k: number): Tint => [t[0] * k, t[1] * k, t[2] * k];

function corners(c: Canvas, x: number, y: number, w: number, h: number, inset: number): void {
  for (const px of [x + inset, x + w - inset]) {
    for (const py of [y + inset, y + h - inset]) c.rivet(px, py, 0.007);
  }
}

function paint(layer: number, n: number, rng: Rng): Canvas {
  const g = 0.006;
  const panel = (c: Canvas, x: number, y: number, w: number, h: number, tint: Tint, z = 1) => {
    c.plate(x + g, y + g, w - 2 * g, h - 2 * g, z, shade(tint, randomRange(rng, 0.85, 1.15)));
    corners(c, x, y, w, h, 0.028);
  };
  switch (layer) {
    case LAYER.wall: {
      const c = new Canvas(n, BLACK, 0.5);
      panel(c, 0, 0, 0.5, 0.62, STEEL);
      panel(c, 0.5, 0, 0.5, 0.3, STEEL);
      panel(c, 0.5, 0.3, 0.25, 0.32, LIGHT);
      panel(c, 0.75, 0.3, 0.25, 0.32, DARK);
      panel(c, 0, 0.62, 0.3, 0.38, DARK);
      panel(c, 0.3, 0.62, 0.7, 0.38, STEEL);
      c.slats(0.36, 0.7, 0.34, 0.22, 7, 0.9);
      c.plate(0.07, 0.1, 0.36, 0.42, -0.5);
      c.plate(0.12, 0.16, 0.26, 0.12, 0.4, shade(LIGHT, 0.9));
      c.slats(0.8, 0.36, 0.15, 0.2, 5, 0.7);
      c.led(0.78, 0.71, 0.035, 0.014, [0.3, 0.8, 1]);
      c.led(0.83, 0.71, 0.035, 0.014, [1, 0.5, 0.1]);
      c.stripes(0.76, 0.86, 0.2, 0.05, 6, AMBER, BLACK);
      return c;
    }
    case LAYER.floor: {
      // v = 0 is the centre line of the floor, so the grating sits under the neon.
      const c = new Canvas(n, BLACK, 0.6);
      for (const x of [0, 0.5]) {
        panel(c, x, 0.2, 0.5, 0.3, DARK);
        panel(c, x, 0.5, 0.5, 0.3, DARK);
      }
      c.tread(0.03, 0.23, 0.94, 0.24, 14);
      c.tread(0.03, 0.53, 0.94, 0.24, 14);
      c.plate(0, 0.8 + g, 1, 0.4 - 2 * g, 0.7, shade(STEEL, 0.75));
      for (const x of [0.03, 0.28, 0.53, 0.78]) {
        c.slats(x, 0.84, 0.19, 0.1, 4, 0.9);
        c.slats(x, 0.06, 0.19, 0.1, 4, 0.9);
      }
      return c;
    }
    case LAYER.ceiling: {
      const c = new Canvas(n, BLACK, 0.45);
      for (let i = 0; i < 8; i++) {
        c.plate(0, i / 8 + 0.012, 1, 0.101, 0.8, shade(i % 2 ? DARK : STEEL, 0.9));
      }
      for (const x of [0.08, 0.58]) c.plate(x, 0, 0.08, 1, 0.7, shade(LIGHT, 0.7));
      for (let i = 0; i < 8; i++) {
        c.rivet(0.12, i / 8 + 0.06, 0.009);
        c.rivet(0.62, i / 8 + 0.06, 0.009);
      }
      return c;
    }
    case LAYER.hazard: {
      const c = new Canvas(n, BLACK, 0.4);
      c.plate(0, 0, 1, 1, 0.5, DARK);
      for (const y of [0.02, 0.27, 0.52, 0.77]) {
        c.stripes(0, y, 1, 0.21, 8, shade(AMBER, 0.75), BLACK);
        c.plate(0, y, 1, 0.21, 0.4);
      }
      return c;
    }
    case LAYER.machine: {
      const c = new Canvas(n, BLACK, 0.55);
      const cells = 6;
      for (let y = 0; y < cells; y++) {
        for (let x = 0; x < cells; x++) {
          const px = x / cells;
          const py = y / cells;
          const s = 1 / cells;
          const tint = [DARK, STEEL, LIGHT][Math.floor(rng() * 3)]!;
          panel(c, px, py, s, s, tint, randomRange(rng, 0.3, 1.2));
          const kind = rng();
          if (kind < 0.35) c.slats(px + 0.04, py + 0.04, s - 0.08, s - 0.08, 4, 0.8);
          else if (kind < 0.6) c.plate(px + 0.045, py + 0.045, s - 0.09, s - 0.09, 0.7);
          else if (kind < 0.75) c.led(px + 0.06, py + 0.07, 0.04, 0.012, [0.4, 1, 0.7]);
        }
      }
      return c;
    }
    default: {
      const c = new Canvas(n, STEEL, 0.65);
      for (const x of [0, 0.5]) c.plate(x + g, 0, 0.5 - 2 * g, 1, 0.4, STEEL);
      return c;
    }
  }
}

export function buildSurfaces(size: number, seed = 77): SurfaceMaps {
  const area = size * size;
  const albedo = new Uint8Array(area * 4 * LAYER_COUNT);
  const detail = new Uint8Array(area * 4 * LAYER_COUNT);
  const rng = mulberry32(seed);
  const grime = fbm(size, rng, 4, 5);
  const grain = fbm(size, rng, 64, 2);
  // Keeps bumps equally steep at any texture size.
  const slope = size / 170;
  const reach = Math.max(2, Math.round(size / 90));
  for (let layer = 0; layer < LAYER_COUNT; layer++) {
    const c = paint(layer, size, rng);
    const h = c.height;
    for (let y = 0; y < size; y++) {
      const up = ((y + 1) % size) * size;
      const down = ((y + size - 1) % size) * size;
      const farUp = ((y + reach) % size) * size;
      const farDown = ((y + size - reach) % size) * size;
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const here = h[i]!;
        const right = y * size + ((x + 1) % size);
        const left = y * size + ((x + size - 1) % size);
        const dx = (h[right]! - h[left]!) * slope + (grain[right]! - grain[left]!) * 0.14;
        const dy = (h[up + x]! - h[down + x]!) * slope + (grain[up + x]! - grain[down + x]!) * 0.14;
        const len = Math.hypot(dx, dy, 1);
        const around =
          (h[y * size + ((x + reach) % size)]! +
            h[y * size + ((x + size - reach) % size)]! +
            h[farUp + x]! +
            h[farDown + x]!) /
          4;
        const crevice = clamp01(1 - Math.max(0, around - here) * 1.1);
        // Paint rubs off where edges stick out; dirt gathers in patches.
        const worn = clamp01((here - around) * 2.2 * (grime[i]! * 2.4 - 0.5));
        const dirt = clamp01((grime[i]! - 0.42) * 2.4);
        const o = (layer * area + i) * 4;
        for (let k = 0; k < 3; k++) {
          const base = c.color[i * 3 + k]! * (1 - 0.45 * dirt) * (0.9 + 0.2 * grain[i]!);
          const value = c.glow[i] ? c.color[i * 3 + k]! : base * (1 - worn) + 0.42 * worn;
          albedo[o + k] = Math.round(Math.sqrt(clamp01(value)) * 255);
        }
        albedo[o + 3] = c.glow[i]! * 255;
        detail[o] = Math.round((-dx / len) * 127.5 + 127.5);
        detail[o + 1] = Math.round((-dy / len) * 127.5 + 127.5);
        detail[o + 2] = Math.round(crevice * 255);
        detail[o + 3] = Math.round(clamp01(c.gloss[i]! * (1 - 0.55 * dirt) + worn * 0.4) * 255);
      }
    }
  }
  return { size, layers: LAYER_COUNT, albedo, detail };
}
