import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { createInputState, type InputState } from '../src/input/inputState';
import { climbFrom, turnFrom } from '../src/input/tiltSteer';
import { raycast } from '../src/sim/collision';
import { detour } from '../src/sim/nav';
import type { Game, GameOptions } from '../src/sim/game';
import type { Target } from '../src/sim/health';
import { localAxis } from '../src/sim/ship';

/** Plays the game through the same InputState as a person, with human-like limits. */
export class Bot {
  readonly input: InputState = createInputState();
  private route: Vector3[] = [];
  private routeIn = 0;
  private aimNoise = new Vector3();
  private t = 0;

  constructor(
    private readonly game: Game,
    /** Turn speed in rad/s, cruise throttle 0..1 and aim error in units. */
    private readonly skill = { turn: 2.2, throttle: 0.65, error: 0.8 },
    /** Only what the simple touch controls offer: no vertical thrust and no fire button. */
    private readonly thumbs = false,
    /** Turn only by tilting the phone, with a person's delay, speed and shaky hands. */
    private readonly tilt = false,
  ) {}

  private visible(p: Vector3, radius: number): boolean {
    const { ship, level } = this.game;
    const to = p.subtract(ship.position);
    const d = to.length();
    return (
      d < 40 && raycast(level.walls, ship.position, to.scaleInPlace(1 / d), d - radius) === null
    );
  }

  private readonly seen: [number, number][] = [];
  private side = 0;
  private back = 0;
  private trim = 0;

  private steer(yaw: number, pitch: number, dt: number): void {
    const { input, t } = this;
    input.lookYaw = input.lookPitch = 0;
    this.seen.push([yaw, pitch]);
    const [x, y] = this.seen.length > 0.15 / dt ? this.seen.shift()! : [0, 0];
    // Eases off early, as people do, because the ship keeps turning until the hand is back.
    // Tilts at least until the ship reacts.
    const wish = Math.abs(x) < 0.03 ? 0 : Math.max(-16, Math.min(16, Math.sign(x) * 2.3 + x * 22));
    const move = (from: number, to: number) =>
      from + Math.max(-90 * dt, Math.min(90 * dt, to - from));
    this.side = move(this.side, wish);
    // Up and down: knows roughly which tilt gives which angle, and corrects what is left.
    const forward = localAxis(this.game.ship.orientation, 0, 0, 1);
    const angle = Math.asin(Math.max(-1, Math.min(1, forward.y))) + y;
    let tip = 0;
    while (tip < 18 && climbFrom(tip, 1) < Math.abs(angle)) tip += 0.25;
    this.trim = Math.max(-3, Math.min(3, this.trim + y * 8 * dt));
    this.back = move(this.back, Math.sign(angle) * tip * 0.9 + this.trim);
    const shake = (k: number) => 0.7 * (Math.sin(t * k) + 0.5 * Math.sin(t * k * 2.7));
    input.yaw = turnFrom(this.side + shake(3.1), 1);
    input.climb = climbFrom(this.back + shake(2.3) * 0.5, 1);
  }

  private target(): Target | null {
    const { game } = this;
    const from = game.ship.position;
    if (game.stage === 'escape') return null;
    const options: Target[] = [...game.enemies.filter((e) => !e.armored)];
    if (game.boss.state === 'fight') {
      options.push(...game.boss.weakPoints.filter((w) => !w.armored && w.health > 0));
    }
    const seen = options.filter((t) => this.visible(t.position, t.radius));
    seen.sort((a, b) => Vector3.Distance(a.position, from) - Vector3.Distance(b.position, from));
    return seen[0] ?? null;
  }

  step(dt: number): InputState {
    const { game, input, skill } = this;
    const { ship } = game;
    this.t += dt;
    this.routeIn -= dt;
    if (this.routeIn <= 0) {
      this.routeIn = 0.25;
      this.route = game.route();
      const wobble = (k: number) => Math.sin(this.t * k) * skill.error;
      this.aimNoise = new Vector3(wobble(2.1), wobble(2.9), wobble(3.7));
    }
    const target = this.target();
    let move: Vector3;
    let aim: Vector3;
    if (target) {
      const to = target.position.subtract(ship.position);
      const d = to.length();
      const flight = target.velocity.scale(d / 75);
      aim = target.position.add(flight).add(this.aimNoise);
      const dir = to.scale(1 / d);
      const side = Vector3.Cross(Vector3.Up(), dir).normalize();
      const flip = Math.sin(this.t * 1.1) > 0 ? 1 : -1;
      move = side.scale(0.8 * flip).add(new Vector3(0, Math.sin(this.t * 1.7) * 0.5, 0));
      if (game.boss.phase === 1 && game.boss.state === 'fight') {
        // Keep circling the same way, so the generator stays in view.
        const out = ship.position.subtract(game.boss.position).normalize();
        move = Vector3.Cross(Vector3.Up(), out).normalize().scale(-0.9);
      }
      if (d > 16) move.addInPlace(dir.scale(0.7));
      else if (d < 9) move.subtractInPlace(dir.scale(0.8));
    } else {
      const next = this.route.find((p) => Vector3.Distance(p, ship.position) > 2.5) ?? game.goal;
      aim = next;
      move = detour(game.level.walls, ship.position, next.subtract(ship.position).normalize());
      move = move.scale(skill.throttle);
      const { boss } = game;
      if (boss.state === 'fight') {
        // No weak point in view: circle around it.
        aim = boss.position;
        const to = boss.position.subtract(ship.position).normalize();
        const side = Vector3.Cross(Vector3.Up(), to).normalize();
        const d = Vector3.Distance(boss.position, ship.position);
        move = side.add(to.scale((d - 12) * 0.2));
      }
    }
    const local = (v: Vector3) => ({
      x: Vector3.Dot(v, localAxis(ship.orientation, 1, 0, 0)),
      y: Vector3.Dot(v, localAxis(ship.orientation, 0, 1, 0)),
      z: Vector3.Dot(v, localAxis(ship.orientation, 0, 0, 1)),
    });
    const a = local(aim.subtract(ship.position));
    const limit = skill.turn * dt;
    const clamp = (v: number) => Math.max(-limit, Math.min(limit, v * dt * 6));
    input.lookYaw = clamp(Math.atan2(a.x, a.z));
    input.lookPitch = clamp(Math.atan2(a.y, Math.hypot(a.x, a.z)));
    const m = local(move);
    input.moveX = m.x;
    input.moveY = m.y;
    input.moveZ = m.z;
    const aligned = a.z > 0 && Math.hypot(a.x, a.y) / a.z < 0.09;
    input.fire = !!target && aligned && game.player.energy > 4;
    const strong = !!target && (target.maxHealth > 70 || game.player.energy === 0);
    input.fire2 = !!target && aligned && strong;
    if (game.player.ammo[game.player.secondary] === 0 && this.routeIn === 0.25) input.cycle = 1;
    if (this.tilt) this.steer(Math.atan2(a.x, a.z), Math.atan2(a.y, Math.hypot(a.x, a.z)), dt);
    if (game.training?.beacons.length) input.moveX = input.moveY = input.moveZ = 0;
    if (this.thumbs) {
      input.moveY = 0;
      input.fire = false;
    }
    return input;
  }
}

export interface RunResult {
  finished: boolean;
  /** Seconds when each stage began. */
  stages: Record<string, number>;
  minutes: number;
}

/** Fly until the end, or until `limit` minutes of game time. */
export function play(
  game: Game,
  bot: Bot,
  limit = 20,
  extra: Partial<GameOptions> = {},
): RunResult {
  const dt = 1 / 60;
  const stages: Record<string, number> = { [game.stage]: 0 };
  const options = { autoLevel: true, autoLevelStrength: 1.5, ...extra };
  while (game.stage !== 'done' && game.time < limit * 60) {
    game.step(bot.step(dt), options, dt);
    game.events.length = 0;
    stages[game.stage] ??= Math.round(game.time);
  }
  return { finished: game.stage === 'done', stages, minutes: game.time / 60 };
}
