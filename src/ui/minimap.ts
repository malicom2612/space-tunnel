import { localAxis, type Ship } from '../sim/ship';
import type { Ring } from '../world/testLevel';

const W = 132;
const H = 148;

/** Top and side views of the path, plus an arrow showing where world-up is. */
export class Minimap {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly min = [Infinity, Infinity, Infinity];
  private readonly max = [-Infinity, -Infinity, -Infinity];

  constructor(
    parent: HTMLElement,
    private readonly rings: readonly Ring[],
  ) {
    this.canvas.className = 'minimap';
    this.canvas.width = W * 2;
    this.canvas.height = H * 2;
    parent.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    for (const { center } of rings) {
      [center.x, center.y, center.z].forEach((v, i) => {
        this.min[i] = Math.min(this.min[i]!, v);
        this.max[i] = Math.max(this.max[i]!, v);
      });
    }
  }

  draw(ship: Ship): void {
    const ctx = this.ctx;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const spanX = this.max[0]! - this.min[0]!;
    const scale = (W - 16) / spanX;
    const px = (x: number) => 8 + (x - this.min[0]!) * scale;
    // Top view: x/z. Side view below it: x/y (shows the shaft).
    const topY = (z: number) => 8 + (this.max[2]! - z) * scale * 0.8;
    const sideY = (y: number) => 62 + (this.max[1]! - y) * scale * 0.8;
    const forward = localAxis(ship.orientation, 0, 0, 1);
    const { x, y, z } = ship.position;
    const views: [(v: number) => number, 'y' | 'z', number][] = [
      [topY, 'z', z],
      [sideY, 'y', y],
    ];
    for (const [map, axis, value] of views) {
      ctx.strokeStyle = '#4aa8c8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      this.rings.forEach((r, i) => {
        const point = [px(r.center.x), map(r.center[axis])] as const;
        if (i === 0) ctx.moveTo(...point);
        else ctx.lineTo(...point);
      });
      ctx.stroke();
      ctx.strokeStyle = ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(px(x), map(value), 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(px(x), map(value));
      ctx.lineTo(px(x) + forward.x * 10, map(value) - forward[axis] * 10);
      ctx.stroke();
    }
    // World-up as seen from the cockpit.
    const right = localAxis(ship.orientation, 1, 0, 0);
    const up = localAxis(ship.orientation, 0, 1, 0);
    const cx = W - 20;
    const cy = H - 20;
    ctx.strokeStyle = '#4aa8c8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ff8a1a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + right.y * 13, cy - up.y * 13);
    ctx.stroke();
    ctx.fillStyle = '#cfefff';
    ctx.font = '10px monospace';
    ctx.fillText('UP', cx - 32, cy + 4);
  }
}
