/** Debug read-out. Toggled with the backquote key or `?debug` in the URL. */
export class StatsHud {
  private readonly el = document.createElement('pre');
  private frames = 0;
  private since = performance.now();
  private shown: boolean;

  constructor(parent: HTMLElement) {
    this.el.className = 'stats';
    parent.appendChild(this.el);
    this.shown = new URLSearchParams(location.search).has('debug');
    this.el.hidden = !this.shown;
  }

  get visible(): boolean {
    return this.shown;
  }

  set visible(value: boolean) {
    this.shown = value;
    this.el.hidden = !value;
  }

  toggle(): void {
    this.visible = !this.visible;
  }

  /** Call once per rendered frame; the text refreshes twice a second. */
  frame(details: () => string): void {
    this.frames++;
    const now = performance.now();
    if (now - this.since < 500) return;
    const fps = (this.frames * 1000) / (now - this.since);
    this.frames = 0;
    this.since = now;
    if (this.visible) this.el.textContent = `${fps.toFixed(0)} FPS\n${details()}`;
  }
}
