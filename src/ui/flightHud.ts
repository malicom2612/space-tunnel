import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { BOSS, PLAYER, type SecondaryKind } from '../sim/config';
import type { Game } from '../sim/game';
import type { GameEvent } from '../sim/events';
import { localAxis } from '../sim/ship';
import { TUNING } from '../sim/tuning';
import type { Rgb, Zone } from '../world/path';
import { ICONS } from './icons';

/** Linear light to a CSS colour, lifted so dark accents stay readable. */
export function cssColor(c: Rgb): string {
  const [r, g, b] = c.map((v) => Math.round(255 * Math.min(1, 0.18 + 0.82 * v ** (1 / 2.2))));
  return `rgb(${r}, ${g}, ${b})`;
}

const WEAPON_NAMES: Record<SecondaryKind, string> = {
  homing: 'Homing',
  rocket: 'Rockets',
  scatter: 'Scatter',
};
const PICKUP_TEXT = {
  health: 'Repairs',
  energy: 'Energy',
  homing: 'Homing missiles',
  rockets: 'Rockets',
  scatter: 'Scatter shells',
  keyRed: 'Red key',
  keyBlue: 'Blue key',
};

export interface HudActions {
  pause(): void;
  toggleView(): void;
  cycleWeapon(): void;
  /** Take the way the phone is held now as straight ahead. */
  centreTilt(): void;
  skipLesson(): void;
  /** Change the tilt sensitivity by one step. */
  tiltSpeed(step: 1 | -1): void;
}

/** Sight, bars, ammo, keys, objective, warnings: everything drawn over the game. */
export class FlightHud {
  readonly root = document.createElement('div');
  /** Called when the selected weapon changes. */
  onWeapon: (icon: string) => void = () => {};
  private zone: Zone | null = null;
  /** Seconds spent in a zone other than the announced one. */
  private newZoneTime = 0;
  private spread = 0;
  private hit = 0;
  private pain = 0;
  private weapon: SecondaryKind | null = null;
  private routeIn = 0;
  private ahead: Vector3 | null = null;
  private distance = 0;
  private toastFor = 0;
  private lesson: string | null = null;
  /** Last text or style written per element, so the page is only touched on change. */
  private readonly written = new Map<string, string>();
  private readonly el: Record<string, HTMLElement> = {};

  constructor(parent: HTMLElement, actions: HudActions) {
    this.root.className = 'hud';
    this.root.innerHTML = `
<div class="pain" data-el="pain"></div>
<div class="status" data-el="status">
  <div class="bar health">${ICONS.health}<i data-el="health"></i><b data-el="healthText"></b></div>
  <div class="bar energy">${ICONS.energy}<i data-el="energy"></i><b data-el="energyText"></b></div>
  <button type="button" class="weapon" aria-label="Next weapon"><span data-el="weaponIcon"></span>
    <span data-el="weaponName"></span><b data-el="ammo"></b></button>
  <div class="keys"><span class="red" data-el="keyRed" hidden>${ICONS.key}</span>
    <span class="blue" data-el="keyBlue" hidden>${ICONS.key}</span></div>
</div>
<div class="topbar">
  <button type="button" aria-label="Pause">${ICONS.pause}</button>
  <button type="button" aria-label="Change view">${ICONS.view}</button>
  <button type="button" aria-label="Centre tilt" data-el="centre" hidden>${ICONS.centre}</button>
</div>
<div class="mission">
  <div class="countdown" data-el="countdown" hidden></div>
  <div class="boss" data-el="boss" hidden><span>${BOSS.name}</span><i data-el="bossBar"></i></div>
  <div class="objective" data-el="objective"></div>
  <div class="lesson" data-el="lesson" hidden>
    <span data-el="hint"></span>
    <div class="row">
      <span class="tilt-speed" data-el="tiltSpeed"><button type="button" aria-label="Tilt less sensitive">−</button>
        <span data-el="tiltValue"></span><button type="button" aria-label="Tilt more sensitive">+</button></span>
      <button type="button">Skip</button>
    </div>
  </div>
  <div class="zone-title" data-el="title"></div>
</div>
<div class="toast" data-el="toast" role="status"></div>
<div class="lock" data-el="lock" hidden><i data-el="lockBar"></i></div>
<div class="sight" data-el="sight">
  <svg viewBox="-60 -60 120 120">
    <path class="arc" d="M-37 37A52 52 0 0 1 -37 -37"/>
    <path class="arc value" pathLength="100" d="M-37 37A52 52 0 0 1 -37 -37"/>
    <g class="ticks"><path d="M0 -9v-6"/><path d="M0 9v6"/><path d="M-9 0h-6"/><path d="M9 0h6"/></g>
    <g class="hit"><path d="M-12 -12l5 5M12 -12l-5 5M-12 12l5 -5M12 12l-5 -5"/></g>
    <circle r="1.4"/>
    <circle class="tilt" r="4.5" data-el="tilt" hidden/>
    <path class="hurt" d="M-34 -62A71 71 0 0 1 34 -62"/>
  </svg>
</div>
<svg class="pointer" data-el="pointer" viewBox="-12 -12 24 24"><path d="M0 -10L8 7L0 3L-8 7Z"/></svg>`;
    parent.appendChild(this.root);
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-el]')) {
      this.el[el.dataset.el!] = el;
    }
    const [weapon, pause, view, centre, less, more, skip] = this.root.querySelectorAll('button');
    weapon!.addEventListener('click', actions.cycleWeapon);
    pause!.addEventListener('click', actions.pause);
    view!.addEventListener('click', actions.toggleView);
    centre!.addEventListener('click', actions.centreTilt);
    less!.addEventListener('click', () => actions.tiltSpeed(-1));
    more!.addEventListener('click', () => actions.tiltSpeed(1));
    skip!.addEventListener('click', actions.skipLesson);
  }

  private write(
    name: string,
    value: string,
    apply: (el: HTMLElement, value: string) => void,
  ): void {
    if (this.written.get(name) === value) return;
    this.written.set(name, value);
    apply(this.el[name.split('.')[0]!]!, value);
  }

  private text(name: string, value: string): void {
    this.write(name, value, (el, v) => (el.textContent = v));
  }

  private fill(name: string, share: number): void {
    const value = Math.max(0, Math.min(1, share)).toFixed(3);
    this.write(name, value, (el, v) => el.style.setProperty('--fill', v));
  }

  private show(name: string, visible: boolean): void {
    this.write(`${name}.show`, String(visible), (el) => el.toggleAttribute('hidden', !visible));
  }

  handle(e: GameEvent, game: Game): void {
    switch (e.type) {
      case 'fire':
        if (e.player) this.spread = 1;
        break;
      case 'hit':
        if (e.player && !e.armored) this.hit = 1;
        break;
      case 'hurt': {
        this.pain = Math.min(1, this.pain + 0.25 + e.amount * 0.03);
        const { ship } = game;
        const to = e.from.subtract(ship.position);
        const x = Vector3.Dot(to, localAxis(ship.orientation, 1, 0, 0));
        const y = Vector3.Dot(to, localAxis(ship.orientation, 0, 1, 0));
        const z = Vector3.Dot(to, localAxis(ship.orientation, 0, 0, 1));
        // From behind reads as "below", like a rear-view hint.
        const angle = z < 0 && Math.hypot(x, y) < -z * 0.5 ? Math.PI : Math.atan2(x, y);
        this.el.sight!.style.setProperty('--hurt', `${angle.toFixed(2)}rad`);
        break;
      }
      case 'pickup':
        this.toast(PICKUP_TEXT[e.kind]);
        break;
      case 'cue':
        if (e.big) this.toast('Well done', 1);
        break;
      case 'locked':
      case 'message':
        this.toast(e.text, 3);
        break;
      case 'empty':
        this.toast('Out of ammo');
        break;
      case 'bossPhase':
        this.toast(e.hint, 5);
        break;
      case 'died':
        this.toast('Ship lost. Returning to the last checkpoint', 3);
        break;
      case 'escape':
        this.toast('The core is unstable. Follow the green arrows out!', 5);
        break;
      default:
        break;
    }
  }

  /** What to practise now, or null outside training. `tilt` is the sensitivity, if tilting. */
  setLesson(lesson: { title: string; hint: string; tilt: number | null } | null): void {
    this.lesson = lesson?.title ?? null;
    this.show('lesson', !!lesson);
    if (!lesson) return;
    this.text('hint', lesson.hint);
    this.show('tiltSpeed', lesson.tilt !== null);
    if (lesson.tilt !== null) this.text('tiltValue', `Tilt ${lesson.tilt.toFixed(1)}`);
  }

  /** A dot beside the sight shows how hard the phone is turning the ship. */
  setTilt(on: boolean, { active, yaw, pitch }: { active: boolean; yaw: number; pitch: number }) {
    this.show('centre', on);
    this.show('tilt', active);
    if (!active) return;
    const at = `translate(${(yaw * 34).toFixed(1)}px, ${(-pitch * 34).toFixed(1)}px)`;
    this.write('tilt.at', at, (el, v) => (el.style.transform = v));
  }

  toast(text: string, seconds = 1.6): void {
    this.toastFor = seconds;
    this.text('toast', text);
  }

  reset(): void {
    this.zone = null;
    this.toastFor = this.pain = this.routeIn = 0;
  }

  update(
    dt: number,
    game: Game,
    zone: Zone,
    project: (p: Vector3) => { x: number; y: number } | null,
  ): void {
    const { player, ship, boss, stage } = game;
    const speed = ship.velocity.length() / TUNING.maxSpeed;
    this.spread *= Math.exp(-dt * 9);
    this.hit *= Math.exp(-dt * 7);
    this.pain *= Math.exp(-dt * 1.8);
    this.toastFor -= dt;
    const sight = (key: string, value: string) =>
      this.write(`sight.${key}`, value, (el, v) => el.style.setProperty(`--${key}`, v));
    sight('spread', (this.spread * 0.5 + speed * 0.18).toFixed(2));
    sight('hit', this.hit.toFixed(2));
    sight('speed', (100 - Math.min(1, speed) * 100).toFixed(0));
    sight('pain', this.pain.toFixed(2));
    const low = player.health <= 30 && player.health > 0;
    const veil = Math.max(this.pain * 0.8, player.health <= 0 ? 1 : low ? 0.3 : 0);
    this.write('pain.opacity', veil.toFixed(2), (el, v) => (el.style.opacity = v));

    this.fill('health', player.health / player.maxHealth);
    this.text('healthText', String(Math.ceil(player.health)));
    this.fill('energy', player.energy / PLAYER.energy);
    this.text('energyText', String(Math.floor(player.energy)));
    this.write('status.low', String(low), (el) => el.classList.toggle('low', low));
    if (player.secondary !== this.weapon) {
      this.weapon = player.secondary;
      this.el.weaponIcon!.innerHTML = ICONS[player.secondary];
      this.text('weaponName', WEAPON_NAMES[player.secondary]);
      this.onWeapon(ICONS[player.secondary]);
    }
    this.text('ammo', String(player.ammo[player.secondary]));
    this.show('keyRed', player.keys.has('red'));
    this.show('keyBlue', player.keys.has('blue'));

    const escaping = stage === 'escape';
    this.show('countdown', escaping);
    if (escaping) this.text('countdown', game.countdown.toFixed(1));
    const fighting = boss.alive;
    this.show('boss', fighting);
    if (fighting) this.fill('bossBar', boss.phaseHealth);
    this.write('toast.show', String(this.toastFor > 0), (el) =>
      el.classList.toggle('show', this.toastFor > 0),
    );
    this.guide(dt, game);
    this.lockOn(game, project);

    // Wait a moment, so hovering on a border does not flash both names.
    this.newZoneTime = zone === this.zone ? 0 : this.newZoneTime + dt;
    if (this.newZoneTime > 0.3 || !this.zone) this.enter(zone);
  }

  /** The arrow around the sight points along the tunnels, not through the walls. */
  private guide(dt: number, game: Game): void {
    const { ship, stage } = game;
    this.routeIn -= dt;
    if (this.routeIn <= 0) {
      this.routeIn = 0.25;
      const route = game.route();
      let left = 0;
      let from = ship.position;
      this.ahead = null;
      for (const p of route) {
        left += Vector3.Distance(from, p);
        from = p;
        if (left > 9 && !this.ahead) this.ahead = p;
      }
      this.ahead ??= game.goal;
      this.distance = left;
    }
    const fighting = stage === 'boss';
    const text = this.lesson ?? (fighting ? BOSS.phases[game.boss.phase]!.hint : game.objective);
    this.text(
      'objective',
      fighting || this.lesson || !text ? text : `${text} · ${Math.round(this.distance)} m`,
    );
    if (!this.ahead) return;
    const to = this.ahead.subtract(ship.position);
    const x = Vector3.Dot(to, localAxis(ship.orientation, 1, 0, 0));
    const y = Vector3.Dot(to, localAxis(ship.orientation, 0, 1, 0));
    const z = Vector3.Dot(to, localAxis(ship.orientation, 0, 0, 1));
    const off = Math.atan2(Math.hypot(x, y), z);
    // Fades away when the ship already points the right way.
    const strength = Math.min(1, Math.max(0, (off - 0.2) / 0.35));
    const turn = Math.atan2(x, y);
    this.write('pointer.turn', `rotate(${turn.toFixed(2)}rad) translateY(-86px)`, (el, v) => {
      el.style.transform = v;
    });
    this.write('pointer.opacity', strength.toFixed(2), (el, v) => (el.style.opacity = v));
  }

  /** Bracket around the enemy that homing missiles would follow. */
  private lockOn(game: Game, project: (p: Vector3) => { x: number; y: number } | null): void {
    const { lock, ship } = game;
    const at = lock && lock.health > 0 ? project(lock.position) : null;
    this.show('lock', !!at);
    if (!at || !lock) return;
    const distance = Vector3.Distance(lock.position, ship.position);
    const size = Math.max(34, Math.min(150, (lock.radius * 1100) / distance));
    const el = this.el.lock!;
    el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    el.style.setProperty('--box', `${size.toFixed(0)}px`);
    this.fill('lockBar', lock.health / lock.maxHealth);
  }

  private enter(zone: Zone): void {
    this.zone = zone;
    this.newZoneTime = 0;
    this.root.style.setProperty('--accent', cssColor(zone.accent));
    const { title } = this.el;
    title!.textContent = zone.name;
    // Restart the CSS animation.
    title!.classList.remove('show');
    void title!.offsetWidth;
    title!.classList.add('show');
  }
}
