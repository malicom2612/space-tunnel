import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Game } from '../sim/game';
import { localAxis, type Ship } from '../sim/ship';
import { DOOR_COLORS } from '../world/levelVisual';
import { isHall, isStep } from '../world/path';
import type { Level } from '../world/station';
import { cssColor } from './flightHud';

const W = 140;
const TOP = 92;
const SIDE = 58;
/** Pixels per unit. */
const SCALE = 0.62;

export interface Marker {
  position: Vector3;
  color: string;
  /** Kept on the edge of the map when it is farther away. */
  sticky?: boolean;
}

interface Line {
  top: Path2D;
  side: Path2D;
  color: string;
  width: number;
}

/** Moving map around the ship: from above, and below it from the side. */
export class Minimap {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly lines = new Map<string, Line>();

  constructor(parent: HTMLElement, level: Level) {
    this.canvas.className = 'minimap';
    this.canvas.width = W * 2;
    this.canvas.height = (TOP + SIDE) * 2;
    parent.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    for (const { path } of level.sections) {
      for (let i = 0; i + 1 < path.rings.length; i++) {
        const a = path.rings[i]!;
        const b = path.rings[i + 1]!;
        if (isStep(a, b)) continue;
        const color = cssColor(a.zone.accent);
        const width = isHall(a) ? a.halfW * 1.5 : 5;
        const key = `${color}${width}`;
        let line = this.lines.get(key);
        if (!line) {
          line = { top: new Path2D(), side: new Path2D(), color, width };
          this.lines.set(key, line);
        }
        line.top.moveTo(a.center.x, -a.center.z);
        line.top.lineTo(b.center.x, -b.center.z);
        line.side.moveTo(a.center.x, -a.center.y);
        line.side.lineTo(b.center.x, -b.center.y);
      }
    }
  }

  draw(ship: Ship, markers: readonly Marker[]): void {
    const { ctx } = this;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, W, TOP + SIDE);
    this.view(ship, markers, 'z', 0, TOP);
    this.view(ship, markers, 'y', TOP, SIDE);
    ctx.fillStyle = '#ffffff24';
    ctx.fillRect(8, TOP, W - 16, 1);
    // World-up as seen from the cockpit.
    const right = localAxis(ship.orientation, 1, 0, 0);
    const up = localAxis(ship.orientation, 0, 1, 0);
    const cx = W - 16;
    const cy = 16;
    ctx.strokeStyle = '#ffffff40';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ff8a1a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + right.y * 9, cy - up.y * 9);
    ctx.stroke();
  }

  private view(
    ship: Ship,
    markers: readonly Marker[],
    axis: 'y' | 'z',
    top: number,
    height: number,
  ): void {
    const { ctx } = this;
    const { position } = ship;
    const cx = W / 2;
    const cy = top + height / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top, W, height);
    ctx.clip();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(SCALE, SCALE);
    ctx.translate(-position.x, position[axis]);
    ctx.lineCap = 'butt';
    for (const { top: above, side, color, width } of this.lines.values()) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.globalAlpha = width > 6 ? 0.42 : 0.85;
      ctx.stroke(axis === 'z' ? above : side);
    }
    ctx.restore();
    for (const m of markers) {
      let x = (m.position.x - position.x) * SCALE;
      let y = -(m.position[axis] - position[axis]) * SCALE;
      const limit = Math.max(Math.abs(x) / (W / 2 - 6), Math.abs(y) / (height / 2 - 6));
      if (limit > 1) {
        if (!m.sticky) continue;
        x /= limit;
        y /= limit;
      }
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(cx + x, cy + y, m.sticky ? 4 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    const forward = localAxis(ship.orientation, 0, 0, 1);
    ctx.strokeStyle = ctx.fillStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + forward.x * 10, cy - forward[axis] * 10);
    ctx.stroke();
    ctx.restore();
  }
}

/** What the map shows besides the tunnels: the objective, doors, keys and hunting enemies. */
export function mapMarkers(game: Game): Marker[] {
  const out: Marker[] = [];
  for (const d of game.training ? [] : game.doors.all) {
    if (!d.opening) out.push({ position: d.position, color: cssColor(DOOR_COLORS[d.kind]) });
  }
  for (const e of game.enemies) {
    if (e.state === 'attack' || e.state === 'search') {
      out.push({ position: e.position, color: '#ff6a55' });
    }
  }
  out.push({ position: game.goal, color: '#ffe27a', sticky: true });
  return out;
}
