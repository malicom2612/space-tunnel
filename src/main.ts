import '@fontsource/oxanium/latin-400.css';
import '@fontsource/oxanium/latin-600.css';
import '@fontsource/oxanium/latin-700.css';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { FixedStepper } from './core/loop';
import { loadSettings, saveSettings } from './core/settings';
import { InputManager } from './input/manager';
import { View } from './render/view';
import { Bolts } from './sim/bolts';
import { createShip, stepShip } from './sim/ship';
import { TUNING } from './sim/tuning';
import { Audio } from './ui/audio';
import { lockDownGestures, tryImmersive } from './ui/browser';
import { FlightHud } from './ui/flightHud';
import { StatsHud } from './ui/hud';
import { Minimap } from './ui/minimap';
import { Screens } from './ui/screens';
import { createSettingsPanel } from './ui/settingsPanel';
import './ui/styles.css';
import { buildTestLevel } from './world/testLevel';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ui = document.getElementById('ui')!;
const debug = new URLSearchParams(location.search).has('debug');
let settings = loadSettings();

const level = buildTestLevel();
const view = new View(canvas, level);
const ship = createShip(level.start);
const bolts = new Bolts();
const audio = new Audio();

const stats = new StatsHud(ui);
const flightHud = new FlightHud(ui, { pause: () => pause(), toggleView: () => toggleView() });
const hud = flightHud.root;
const minimap = new Minimap(hud, level.rings);

/** Portrait phones only get the rotate hint. */
const portrait = matchMedia('(orientation: portrait) and (pointer: coarse)');
let contextLost = false;
let playing = false;
let screenBeforeSettings: 'start' | 'pause' = 'start';

const toggleView = () => (view.thirdPerson = !view.thirdPerson);
const input = new InputManager(canvas, ui, settings, {
  pause: () => {
    if (playing) pause();
    else if (screens.current === 'settings') screens.show(screenBeforeSettings);
    else if (screens.current === 'pause') play();
  },
  toggleView,
  confirm: () => {
    if (screens.current === 'start' || screens.current === 'pause') play();
  },
  modeChanged: (mode) => screens.setMode(mode),
});

const applySettings = () => {
  input.apply(settings);
  view.setQuality(settings.quality);
  view.motion = settings.cameraMotion;
  stats.visible = settings.showStats || debug;
};
const panel = createSettingsPanel(settings, (next) => {
  settings = next;
  saveSettings(settings);
  applySettings();
});
const screens = new Screens(ui, panel, {
  play: () => play(),
  settings: () => {
    screenBeforeSettings = screens.current === 'pause' ? 'pause' : 'start';
    screens.show('settings');
  },
  back: () => screens.show(screenBeforeSettings),
});
screens.setMode(input.mode);

function setPlaying(value: boolean): void {
  playing = value;
  hud.hidden = !value;
  input.setEnabled(value);
  stepper.reset();
}

function play(): void {
  if (portrait.matches || contextLost) return;
  audio.unlock();
  screens.show(null);
  setPlaying(true);
  // Pointer lock first: both calls need the same click.
  if (input.mode === 'desktop') input.desktop.lock();
  void tryImmersive();
}

function pause(): void {
  if (!playing) return;
  setPlaying(false);
  screens.show('pause');
  if (document.pointerLockElement) document.exitPointerLock();
}

const previous = { position: ship.position.clone(), orientation: ship.orientation.clone() };
const pose = { position: ship.position.clone(), orientation: ship.orientation.clone() };
const stepper = new FixedStepper((dt) => {
  previous.position.copyFrom(ship.position);
  previous.orientation.copyFrom(ship.orientation);
  const fired = bolts.fired;
  stepShip(ship, input.state, settings, level.triangles, dt);
  bolts.step(ship, input.state.fire, level.triangles, dt);
  if (bolts.fired !== fired) {
    audio.shot();
    flightHud.shot();
  }
});

applySettings();
screens.show('start');
hud.hidden = true;

window.addEventListener('keydown', (e) => {
  if (e.code === 'Backquote') stats.toggle();
});

lockDownGestures();
// Esc releases the pointer without sending a key event.
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && input.mode === 'desktop') pause();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

const rotateHint = document.createElement('div');
rotateHint.className = 'notice';
rotateHint.textContent = '⟳ Rotate your device to landscape';
const lostNotice = document.createElement('div');
lostNotice.className = 'notice';
lostNotice.textContent = 'Graphics context lost — restoring…';
ui.append(rotateHint, lostNotice);
const updateNotices = () => {
  rotateHint.hidden = !portrait.matches;
  lostNotice.hidden = !contextLost;
  if (portrait.matches || contextLost) pause();
  view.resize();
};
portrait.addEventListener('change', updateNotices);
view.engine.onContextLostObservable.add(() => {
  contextLost = true;
  updateNotices();
});
view.engine.onContextRestoredObservable.add(() => {
  contextLost = false;
  updateNotices();
});
new ResizeObserver(() => view.resize()).observe(canvas);
window.addEventListener('resize', () => view.resize());
updateNotices();

document.getElementById('loading')?.remove();
let last = performance.now();
view.engine.runRenderLoop(() => {
  const now = performance.now();
  const dt = (now - last) / 1000;
  input.poll();
  if (playing) {
    const alpha = stepper.advance(dt);
    Vector3.LerpToRef(previous.position, ship.position, alpha, pose.position);
    Quaternion.SlerpToRef(previous.orientation, ship.orientation, alpha, pose.orientation);
    minimap.draw(ship);
    if (bolts.impacts.length > 0) flightHud.impact();
    flightHud.update(dt, ship.velocity.length() / TUNING.maxSpeed, view.zone);
  }
  last = now;
  view.render(pose, ship, bolts, playing ? dt : 0);
  stats.frame(
    () =>
      `draw calls ${view.drawCalls}\ntriangles ${view.triangles}\nquality ${view.quality}\ninput ${input.mode}`,
  );
});

if (debug) {
  // Read-only peek for automated browser checks.
  Object.assign(window, { __game: { ship, bolts, input, view } });
}
