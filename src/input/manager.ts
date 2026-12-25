import { DesktopInput } from './desktop';
import { mapGamepad } from './gamepadMapping';
import { createInputState, type InputState } from './inputState';
import { applyLookOptions, type InputMode, type LookOptions } from './options';
import { TiltInput, type TiltMode } from './tilt';
import { TouchInput, type TouchLayout } from './touch';

export interface InputActions {
  pause(): void;
  toggleView(): void;
  /** Gamepad A button, for menus. */
  confirm(): void;
  modeChanged(mode: InputMode): void;
}

export type InputSettings = LookOptions & {
  scheme: 'auto' | InputMode;
  touch: TouchLayout & {
    tilt: TiltMode;
    tiltSensitivity: number;
    tiltInvertY: boolean;
    tiltInvertX: boolean;
  };
};

/** Picks the active scheme (auto-detected or forced) and fills one InputState. */
export class InputManager {
  readonly state: InputState = createInputState();
  readonly desktop: DesktopInput;
  readonly touch: TouchInput;
  readonly tilt = new TiltInput();
  private detected: InputMode = matchMedia('(pointer: coarse)').matches ? 'touch' : 'desktop';
  private current: InputMode = this.detected;
  private settings: InputSettings;
  private padButtons: boolean[] = [];
  private enabled = false;

  constructor(
    canvas: HTMLCanvasElement,
    ui: HTMLElement,
    settings: InputSettings,
    private readonly actions: InputActions,
  ) {
    this.desktop = new DesktopInput(canvas);
    this.touch = new TouchInput(ui);
    this.settings = settings;
    window.addEventListener(
      'pointerdown',
      (e) => this.detect(e.pointerType === 'touch' ? 'touch' : 'desktop'),
      true,
    );
    window.addEventListener('keydown', (e) => {
      this.detect('desktop');
      if (e.repeat) return;
      if (e.code === 'KeyV' && this.enabled) actions.toggleView();
      // P toggles. Esc only pauses: it may also arrive just after releasing the mouse.
      if (e.code === 'KeyP' || (e.code === 'Escape' && this.enabled)) actions.pause();
    });
    this.apply(settings);
  }

  get mode(): InputMode {
    return this.current;
  }

  apply(settings: InputSettings): void {
    this.settings = settings;
    this.touch.setLayout(settings.touch);
    this.update();
  }

  /** Controls are only shown and read while the game is running. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.desktop.reset();
    this.touch.reset();
    this.tilt.reset();
    Object.assign(this.state, createInputState());
    this.update();
  }

  private detect(mode: InputMode): void {
    if (this.detected === mode) return;
    this.detected = mode;
    this.update();
  }

  private update(): void {
    const mode = this.settings.scheme === 'auto' ? this.detected : this.settings.scheme;
    this.touch.setVisible(this.enabled && mode === 'touch');
    if (mode === this.current) return;
    this.current = mode;
    Object.assign(this.state, createInputState());
    this.actions.modeChanged(mode);
  }

  /** Gamepads have no events for input, so this must run every frame, paused or not. */
  private pollGamepad(): Gamepad | null {
    const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected) ?? null;
    if (!pad) return null;
    const now = pad.buttons.map((b) => b.pressed);
    const before = this.padButtons;
    const hit = (i: number) => now[i] === true && before[i] !== true;
    if (now.some(Boolean) || pad.axes.some((a) => Math.abs(a) > 0.5)) this.detect('gamepad');
    this.padButtons = now;
    if (hit(9)) this.actions.pause();
    if (hit(3)) this.actions.toggleView();
    if (hit(2) && this.enabled) this.state.cycle++;
    if (hit(0) && !this.enabled) this.actions.confirm();
    return pad;
  }

  /** Call once per frame, before stepping the simulation. */
  poll(): InputState {
    const pad = this.pollGamepad();
    if (!this.enabled) return this.state;
    const s = this.state;
    // The simulation consumes look deltas; start clean so they are scaled exactly once.
    const pendingYaw = s.lookYaw;
    const pendingPitch = s.lookPitch;
    s.lookYaw = s.lookPitch = 0;
    if (this.current === 'desktop') this.desktop.read(s);
    else if (this.current === 'touch') this.touch.read(s);
    else if (pad) mapGamepad(pad, s);
    else Object.assign(s, createInputState());
    applyLookOptions(s, this.settings);
    // The phone has its own sensitivity and directions, apart from dragging.
    s.climb = null;
    const { tilt, tiltSensitivity, tiltInvertX, tiltInvertY } = this.settings.touch;
    if (tilt !== 'off' && this.current === 'touch') {
      const options = { sensitivity: tiltSensitivity, invertX: tiltInvertX, invertY: tiltInvertY };
      this.tilt.read(s, options);
    } else {
      this.tilt.reset();
      this.tilt.steering.active = false;
    }
    // Keep deltas from frames that ran no simulation step (high refresh screens).
    s.lookYaw += pendingYaw;
    s.lookPitch += pendingPitch;
    return s;
  }
}
