import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Rgb } from '../world/path';

/** Flat-shaded parts for the 'hull' shader. `glow` 1 = fully self-lit. */
export class HullMesh {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];

  tri(a: Vector3, b: Vector3, c: Vector3, color: Rgb, glow = 0): void {
    const n = Vector3.Cross(b.subtract(a), c.subtract(a)).normalize();
    for (const p of [a, b, c]) {
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(n.x, n.y, n.z);
      this.colors.push(...color, glow);
    }
  }

  quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, color: Rgb, glow = 0): void {
    this.tri(a, b, c, color, glow);
    this.tri(a, c, d, color, glow);
  }

  /** Skin over matching cross-sections, with both ends closed. */
  loft(sections: Vector3[][], color: Rgb | ((side: number, k: number) => Rgb), glow = 0): void {
    const pick = (side: number, k: number) =>
      typeof color === 'function' ? color(side, k) : color;
    for (let k = 0; k + 1 < sections.length; k++) {
      const a = sections[k]!;
      const b = sections[k + 1]!;
      for (let i = 0; i < a.length; i++) {
        const j = (i + 1) % a.length;
        this.quad(a[i]!, b[i]!, b[j]!, a[j]!, pick(i, k), glow);
      }
    }
    for (const [s, k] of [
      [sections[0]!, 0],
      [sections[sections.length - 1]!, sections.length - 2],
    ] as const) {
      for (let i = 1; i + 1 < s.length; i++) this.tri(s[0]!, s[i]!, s[i + 1]!, pick(0, k), glow);
    }
  }
}
