import type { InputMode } from '../input/options';

const HELP: Record<InputMode, [keys: string, action: string][]> = {
  desktop: [
    ['W A S D', 'Move'],
    ['Mouse', 'Look'],
    ['Space / C', 'Up / down'],
    ['Q / E', 'Roll'],
    ['Click', 'Laser'],
    ['Right click / F', 'Secondary'],
    ['Wheel / R', 'Next weapon'],
    ['V', 'Change view'],
    ['P / Esc', 'Pause'],
  ],
  touch: [
    ['Left thumb', 'Move'],
    ['Right thumb', 'Drag to look'],
    ['Buttons', 'Up, down, roll'],
    ['Fire, Ammo', 'Drag to aim too'],
    ['Weapon name', 'Next weapon'],
  ],
  gamepad: [
    ['Left stick', 'Move'],
    ['Right stick', 'Look'],
    ['RT / LT', 'Up / down'],
    ['LB / RB', 'Roll'],
    ['A / B', 'Laser / secondary'],
    ['X', 'Next weapon'],
    ['Y', 'Change view'],
    ['Start', 'Pause'],
  ],
};

const SIMPLE_TOUCH: [string, string][] = [
  ['Left thumb', 'Move. Pull far up and let go to keep flying'],
  ['Right thumb', 'Aim. You fly where you look'],
  ['On target', 'The laser fires by itself'],
  ['Ammo', 'Missiles'],
];
const TILT: [string, string] = [
  'Tilt the phone',
  'Turn. Hold it level to stop. Dragging works too',
];
const MANUAL_FIRE: [string, string] = ['Fire', 'Laser. Drag it to aim too'];

export interface TouchHelp {
  simple: boolean;
  autoFire: boolean;
  tilt: 'steer' | 'aim' | 'off';
}

export type Screen = 'start' | 'pause' | 'settings' | 'complete' | null;

export interface ScreenActions {
  play(): void;
  settings(): void;
  back(): void;
  restart(): void;
  /** From the menu into training, or from training into the mission. */
  training(): void;
  /** Switch steering by tilt on or off. */
  tilt(): void;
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
  private readonly results = document.createElement('dl');
  private readonly play: HTMLButtonElement;
  private readonly restart: HTMLButtonElement;
  private readonly training: HTMLButtonElement;
  private readonly tilt: HTMLButtonElement;
  private readonly note = document.createElement('p');
  private readonly menu = document.createElement('div');
  private readonly options = document.createElement('div');
  current: Screen = null;
  private inTraining = false;

  constructor(parent: HTMLElement, panel: HTMLElement, actions: ScreenActions) {
    this.root.className = 'screen';
    this.menu.className = this.options.className = 'column';
    this.play = button('', () => actions.play());
    this.play.className = 'primary';
    this.restart = button('', () => actions.restart());
    this.results.className = 'results';
    this.training = button('', () => actions.training());
    this.tilt = button('', () => actions.tilt());
    this.note.className = 'note';
    this.note.setAttribute('role', 'status');
    this.note.hidden = true;
    const row = document.createElement('div');
    row.className = 'row';
    row.append(
      this.training,
      this.tilt,
      button('Settings', () => actions.settings()),
    );
    this.menu.append(this.help, this.results, this.play, this.restart, row);
    this.options.append(
      panel,
      button('Done', () => actions.back()),
    );
    this.root.append(this.title, this.note, this.menu, this.options);
    parent.appendChild(this.root);
  }

  /** `training`: the game behind this screen is a practice flight. */
  show(screen: Screen, training = this.inTraining): void {
    this.inTraining = training;
    this.current = screen;
    this.root.hidden = screen === null;
    this.menu.hidden = screen === 'settings';
    this.options.hidden = screen !== 'settings';
    const titles = { start: 'Space Tunnel', pause: 'Paused', settings: 'Settings' };
    this.title.textContent =
      screen !== 'complete'
        ? titles[screen ?? 'start']
        : training
          ? 'Training complete'
          : 'You made it out';
    const done = screen === 'complete';
    this.results.hidden = !done;
    this.help.hidden = done;
    this.play.hidden = done;
    this.restart.hidden = !done && screen !== 'pause';
    this.restart.textContent = training
      ? done
        ? 'Train again'
        : 'Restart training'
      : done
        ? 'Fly again'
        : 'Restart level';
    this.training.textContent = training ? 'Start the mission' : 'Training';
    // Leaving a mission halfway would lose it, so that is only offered before and after.
    this.training.hidden = screen === 'pause' && !training;
    this.restart.classList.toggle('primary', done);
    this.play.textContent = screen === 'pause' ? 'Resume' : 'Launch';
    this.root.dataset.screen = screen ?? '';
    this.root.scrollTop = 0;
  }

  setResults(rows: [label: string, value: string][]): void {
    this.fill(this.results, rows);
  }

  setMode(mode: InputMode, touch: TouchHelp): void {
    const rows = SIMPLE_TOUCH.map((row) =>
      row[0] === 'Right thumb' && touch.tilt === 'steer' ? TILT : row,
    );
    const simple = touch.autoFire
      ? rows
      : rows.map((row) => (row[0] === 'On target' ? MANUAL_FIRE : row));
    this.fill(this.help, mode === 'touch' && touch.simple ? simple : HELP[mode]);
    this.tilt.hidden = mode !== 'touch';
    this.tilt.textContent = `Tilt steering: ${touch.tilt === 'steer' ? 'on' : 'off'}`;
    this.tilt.setAttribute('aria-pressed', String(touch.tilt === 'steer'));
  }

  /** A short explanation under the title; empty hides it. */
  setNote(text: string): void {
    this.note.textContent = text;
    this.note.hidden = !text;
  }

  private fill(list: HTMLElement, rows: readonly [string, string][]): void {
    list.replaceChildren(
      ...rows.map(([keys, action]) => {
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
