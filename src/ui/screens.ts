import type { InputMode } from '../input/options';

const HELP: Record<InputMode, [keys: string, action: string][]> = {
  desktop: [
    ['W A S D', 'Move'],
    ['Mouse', 'Look'],
    ['Space / C', 'Up / down'],
    ['Q / E', 'Roll'],
    ['Click', 'Fire'],
    ['V', 'Change view'],
    ['P / Esc', 'Pause'],
  ],
  touch: [
    ['Left side', 'Move'],
    ['Right side', 'Drag to look'],
    ['Buttons', 'Up, down, roll'],
    ['Fire', 'Drag it to aim too'],
  ],
  gamepad: [
    ['Left stick', 'Move'],
    ['Right stick', 'Look'],
    ['RT / LT', 'Up / down'],
    ['LB / RB', 'Roll'],
    ['A', 'Fire'],
    ['Y', 'Change view'],
    ['Start', 'Pause'],
  ],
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
  private readonly help = document.createElement('dl');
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
    this.play.textContent = screen === 'pause' ? 'Resume' : 'Launch';
    this.root.dataset.screen = screen ?? '';
    this.root.scrollTop = 0;
  }

  setMode(mode: InputMode): void {
    this.help.replaceChildren(
      ...HELP[mode].map(([keys, action]) => {
        const row = document.createElement('div');
        const dt = document.createElement('dt');
        const dd = document.createElement('dd');
        dt.textContent = keys;
        dd.textContent = action;
        row.append(dt, dd);
        return row;
      }),
    );
  }
}
