import type { InputMode } from '../input/options';

const HELP: Record<InputMode, string> = {
  desktop:
    'WASD move · Space / C up / down · Q / E roll · mouse look · click fire · V view · P or Esc pause',
  touch:
    'Left side: move · right side: drag to look · buttons: up / down, roll, fire (drag on FIRE also aims)',
  gamepad:
    'Left stick move · right stick look · RT / LT up / down · LB / RB roll · A fire · Y view · Start pause',
};

export type Screen = 'start' | 'pause' | 'settings' | null;

export interface ScreenActions {
  play(): void;
  settings(): void;
  back(): void;
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = label;
  el.addEventListener('click', onClick);
  return el;
}

/** Full-screen overlays: start, pause and settings. */
export class Screens {
  private readonly root = document.createElement('div');
  private readonly title = document.createElement('h1');
  private readonly help = document.createElement('p');
  private readonly play: HTMLButtonElement;
  private readonly menu = document.createElement('div');
  private readonly options = document.createElement('div');
  current: Screen = null;

  constructor(parent: HTMLElement, panel: HTMLElement, actions: ScreenActions) {
    this.root.className = 'screen';
    this.menu.className = this.options.className = 'column';
    this.play = button('', () => actions.play());
    this.play.className = 'primary';
    this.menu.append(
      this.help,
      this.play,
      button('Settings', () => actions.settings()),
    );
    this.options.append(
      panel,
      button('Done', () => actions.back()),
    );
    this.root.append(this.title, this.menu, this.options);
    parent.appendChild(this.root);
  }

  show(screen: Screen): void {
    this.current = screen;
    this.root.hidden = screen === null;
    this.menu.hidden = screen === 'settings';
    this.options.hidden = screen !== 'settings';
    this.title.textContent =
      screen === 'pause' ? 'Paused' : screen === 'settings' ? 'Settings' : 'Space Tunnel';
    this.play.textContent = screen === 'pause' ? 'Resume' : 'Tap / click to start';
    this.root.scrollTop = 0;
  }

  setMode(mode: InputMode): void {
    this.help.textContent = HELP[mode];
  }
}
