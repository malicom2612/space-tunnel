import type { Rgb, Zone } from '../world/path';
import { ICONS } from './icons';

/** Linear light to a CSS colour, lifted so dark accents stay readable. */
export function cssColor(c: Rgb): string {
  const [r, g, b] = c.map((v) => Math.round(255 * Math.min(1, 0.18 + 0.82 * v ** (1 / 2.2))));
  return `rgb(${r}, ${g}, ${b})`;
}

/** Sight with a speed arc, plus the zone title and the two corner buttons. */
export class FlightHud {
  readonly root = document.createElement('div');
  private readonly sight: HTMLElement;
  private readonly speedArc: SVGPathElement;
  private readonly speedText: HTMLElement;
  private readonly title: HTMLElement;
  private zone: Zone | null = null;
  /** Seconds spent in a zone other than the announced one. */
  private newZoneTime = 0;
  private spread = 0;
  private hit = 0;

  constructor(parent: HTMLElement, actions: { pause(): void; toggleView(): void }) {
    this.root.className = 'hud';
    this.root.innerHTML = `
<div class="topbar">
  <button type="button" aria-label="Pause">${ICONS.pause}</button>
  <button type="button" aria-label="Change view">${ICONS.view}</button>
</div>
<div class="zone-title"></div>
<div class="sight">
  <svg viewBox="-60 -60 120 120">
    <path class="arc" d="M-37 37A52 52 0 0 1 -37 -37"/>
    <path class="arc value" pathLength="100" d="M-37 37A52 52 0 0 1 -37 -37"/>
    <g class="ticks"><path d="M0 -9v-6"/><path d="M0 9v6"/><path d="M-9 0h-6"/><path d="M9 0h6"/></g>
    <g class="hit"><path d="M-12 -12l5 5M12 -12l-5 5M-12 12l5 -5M12 12l-5 -5"/></g>
    <circle r="1.4"/>
  </svg>
  <span class="speed"></span>
</div>`;
    parent.appendChild(this.root);
    const [pause, view] = this.root.querySelectorAll('button');
    pause!.addEventListener('click', actions.pause);
    view!.addEventListener('click', actions.toggleView);
    this.sight = this.root.querySelector('.sight')!;
    this.speedArc = this.root.querySelector('.value')!;
    this.speedText = this.root.querySelector('.speed')!;
    this.title = this.root.querySelector('.zone-title')!;
  }

  shot(): void {
    this.spread = 1;
  }

  impact(): void {
    this.hit = 1;
  }

  /** `speed` is 0..1 of the maximum. */
  update(dt: number, speed: number, zone: Zone): void {
    this.spread *= Math.exp(-dt * 9);
    this.hit *= Math.exp(-dt * 7);
    this.sight.style.setProperty('--spread', (this.spread * 0.5 + speed * 0.18).toFixed(3));
    this.sight.style.setProperty('--hit', this.hit.toFixed(3));
    this.speedArc.style.strokeDashoffset = (100 - Math.min(1, speed) * 100).toFixed(1);
    const text = String(Math.round(speed * 100));
    if (this.speedText.textContent !== text) this.speedText.textContent = text;
    // Wait a moment, so hovering on a border does not flash both names.
    this.newZoneTime = zone === this.zone ? 0 : this.newZoneTime + dt;
    if (this.newZoneTime > 0.3 || !this.zone) this.enter(zone);
  }

  private enter(zone: Zone): void {
    this.zone = zone;
    this.newZoneTime = 0;
    this.root.style.setProperty('--accent', cssColor(zone.accent));
    this.title.textContent = zone.name;
    // Restart the CSS animation.
    this.title.classList.remove('show');
    void this.title.offsetWidth;
    this.title.classList.add('show');
  }
}
