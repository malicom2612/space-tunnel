import '@fontsource/oxanium/latin-400.css';
import '@fontsource/oxanium/latin-600.css';
import '@fontsource/oxanium/latin-700.css';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { AudioEngine } from './audio/engine';
import { FixedStepper } from './core/loop';
import { loadSettings, sanitizeSettings, saveSettings, type Settings } from './core/settings';
import { InputManager } from './input/manager';
import { View } from './render/view';
import type { GameEvent } from './sim/events';
import { Game, type GameOptions } from './sim/game';
import { localAxis } from './sim/ship';
import { LESSONS, Training } from './sim/training';
import { lessonHint, lessonTitle } from './ui/trainingText';
import { lockDownGestures, tryImmersive } from './ui/browser';
import { FlightHud } from './ui/flightHud';
import { StatsHud } from './ui/hud';
import { mapMarkers, Minimap } from './ui/minimap';
import { Screens } from './ui/screens';
import { createSettingsPanel } from './ui/settingsPanel';
import './ui/styles.css';
import { buildStation } from './world/station';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ui = document.getElementById('ui')!;
const debug = new URLSearchParams(location.search).has('debug');
let settings = loadSettings();

const level = buildStation();
const view = new View(canvas, level);
let game = new Game(level);
const audio = new AudioEngine();

const stats = new StatsHud(ui);
const flightHud = new FlightHud(ui, {
  pause: () => pause(),
  toggleView: () => toggleView(),
  cycleWeapon: () => input.state.cycle++,
  skipLesson: () => game.training?.skip(game.enemies, game.events),
  tiltSpeed: (step) => {
    const tiltSensitivity = settings.touch.tiltSensitivity + step * 0.2;
    change(sanitizeSettings({ ...settings, touch: { ...settings.touch, tiltSensitivity } }));
    panel.set(settings);
  },
  centreTilt: () => {
    input.tilt.reset();
    flightHud.toast('Tilt centred');
  },
});
const hud = flightHud.root;
const minimap = new Minimap(hud, level);

/** Portrait phones only get the rotate hint. */
const portrait = matchMedia('(orientation: portrait) and (pointer: coarse)');
let contextLost = false;
let playing = false;
let screenBeforeSettings: 'start' | 'pause' | 'complete' = 'start';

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
    else if (screens.current === 'complete') restart();
  },
  modeChanged: () => showControls(),
});

const applySettings = () => {
  input.apply(settings);
  view.setQuality(settings.quality);
  view.motion = settings.cameraMotion;
  audio.setVolumes(settings.effectsVolume, settings.musicVolume);
  stats.visible = settings.showStats || debug;
};
function showControls(): void {
  screens.setMode(input.mode, settings.touch);
}

/** Take over new settings from the panel or a button, keep them and show them everywhere. */
function change(next: Settings): void {
  const { tilt } = settings.touch;
  settings = next;
  saveSettings(settings);
  applySettings();
  showControls();
  if (next.touch.tilt !== tilt) void updateTilt();
}

const TILT_NOTES = {
  closed: 'No tilt this time: the motion sensor was not allowed. Dragging still works.',
  denied: 'Tilt is off: the browser did not allow the motion sensor. Dragging still works.',
  missing: 'Tilt is off: no motion sensor found. Dragging still works.',
};
/** Call from a tap; the browser may ask for permission, iOS after every reload. */
async function updateTilt(): Promise<void> {
  const mode = settings.touch.tilt;
  if (mode === 'off') {
    input.tilt.stop();
    screens.setNote('');
    return;
  }
  const answer = await input.tilt.ask(mode);
  if (settings.touch.tilt !== mode) return;
  if (answer === 'ok') {
    // Listening is enough to go on; a missing sensor is noticed a little later.
    void input.tilt.start(mode).then((works) => {
      if (!works) tiltFailed('missing');
    });
    screens.setNote('');
  } else {
    tiltFailed(answer);
  }
}

function tiltFailed(why: keyof typeof TILT_NOTES): void {
  // A question that was only closed is asked again at the next launch.
  if (why === 'closed') {
    input.tilt.stop();
  } else {
    change({ ...settings, touch: { ...settings.touch, tilt: 'off' } });
    panel.set(settings);
  }
  screens.setNote(TILT_NOTES[why]);
  if (playing || starting) flightHud.toast(TILT_NOTES[why], 5);
}

/** What the simulation needs to know, given how the player is steering right now. */
function gameOptions(): GameOptions {
  const { autoFire, aimAssist, tilt } = settings.touch;
  const simple = input.mode === 'touch' && settings.touch.simple;
  return {
    // Simple controls have no roll buttons, so the ship must level itself.
    autoLevel: settings.autoLevel || simple,
    autoLevelStrength: settings.autoLevelStrength,
    assist: simple ? { autoFire, aimAssist, strong: tilt === 'steer' } : undefined,
    easy: settings.difficulty === 'auto' ? simple : settings.difficulty === 'easy',
  };
}

const panel = createSettingsPanel(settings, change);
const screens = new Screens(ui, panel.element, {
  play: () => play(),
  settings: () => {
    const { current } = screens;
    screenBeforeSettings = current === 'pause' || current === 'complete' ? current : 'start';
    screens.show('settings');
  },
  back: () => screens.show(screenBeforeSettings),
  restart: () => restart(),
  training: () => restart(!game.training || screens.current === 'start'),
  tilt: () => {
    const tilt = settings.touch.tilt === 'steer' ? 'off' : 'steer';
    change({ ...settings, touch: { ...settings.touch, tilt } });
    panel.set(settings);
  },
});
flightHud.onWeapon = (icon) => input.touch.setSecondary(icon);
showControls();

function setPlaying(value: boolean): void {
  playing = value;
  hud.hidden = !value;
  input.setEnabled(value);
  audio.setPaused(!value);
  stepper.reset();
}

function play(): void {
  if (portrait.matches || contextLost) return;
  audio.unlock();
  if (settings.touch.tilt !== 'off' && input.mode === 'touch') {
    // Everything here needs the tap itself. Then wait, so the fight does not start behind a
    // permission question.
    if (starting) return;
    starting = true;
    const tilt = updateTilt();
    void tryImmersive();
    void tilt.finally(() => {
      starting = false;
      if (!portrait.matches && !contextLost) begin();
    });
    return;
  }
  begin();
  // Pointer lock first: both calls need the same click.
  if (input.mode === 'desktop') input.desktop.lock();
  void tryImmersive();
}

let starting = false;
function begin(): void {
  screens.show(null);
  setPlaying(true);
}

function pause(): void {
  if (!playing) return;
  setPlaying(false);
  screens.show('pause', game.training !== null);
  if (document.pointerLockElement) document.exitPointerLock();
}

function restart(training = game.training !== null): void {
  game = new Game(level, 1, training ? new Training(level.arena) : null);
  view.reset();
  flightHud.reset();
  snapPose();
  play();
}

function currentLesson() {
  const { training } = game;
  if (!training) return null;
  const { lesson, number, progress } = training;
  return {
    title: `${number}/${LESSONS.length} ${lessonTitle(lesson)} · ${progress[0]}/${progress[1]}`,
    hint: lessonHint(lesson, input.mode, settings.touch),
    tilt: input.mode === 'touch' && input.tilt.steers ? settings.touch.tiltSensitivity : null,
  };
}

/** Seconds from finishing the level to the results. */
const VICTORY_LAP = 1.2;
let finishedFor = 0;

function finish(): void {
  setPlaying(false);
  const minutes = Math.floor(game.time / 60);
  const seconds = String(Math.floor(game.time % 60)).padStart(2, '0');
  const { training } = game;
  if (training) {
    screens.setResults([
      ['Time', `${minutes}:${seconds}`],
      ['Lessons', `${LESSONS.length - training.skipped} of ${LESSONS.length}`],
    ]);
    screens.show('complete', true);
    if (document.pointerLockElement) document.exitPointerLock();
    return;
  }
  const { shots } = game.player;
  const accuracy = shots > 0 ? Math.min(100, Math.round((game.projectiles.hits / shots) * 100)) : 0;
  screens.setResults([
    ['Time', `${minutes}:${seconds}`],
    ['Enemies destroyed', String(game.kills)],
    ['Accuracy', `${accuracy}%`],
    ['Ships lost', String(game.deaths)],
  ]);
  screens.show('complete', false);
  if (document.pointerLockElement) document.exitPointerLock();
}

function handle(e: GameEvent): void {
  view.handle(e);
  flightHud.handle(e, game);
  audio.handle(e);
  if (e.type === 'respawn') snapPose();
}

const previous = { position: Vector3.Zero(), orientation: Quaternion.Identity() };
const pose = { position: Vector3.Zero(), orientation: Quaternion.Identity() };
/** After a jump there is nothing to blend from. */
function snapPose(): void {
  for (const p of [previous, pose]) {
    p.position.copyFrom(game.ship.position);
    p.orientation.copyFrom(game.ship.orientation);
  }
}
snapPose();
let options = gameOptions();
const stepper = new FixedStepper((dt) => {
  previous.position.copyFrom(game.ship.position);
  previous.orientation.copyFrom(game.ship.orientation);
  game.step(input.state, options, dt);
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
let alpha = 1;
view.engine.runRenderLoop(() => {
  const now = performance.now();
  const dt = (now - last) / 1000;
  last = now;
  input.poll();
  if (playing) {
    options = gameOptions();
    alpha = stepper.advance(dt);
    for (const e of game.events.splice(0)) handle(e);
    const { ship } = game;
    Vector3.LerpToRef(previous.position, ship.position, alpha, pose.position);
    Quaternion.SlerpToRef(previous.orientation, ship.orientation, alpha, pose.orientation);
    minimap.draw(ship, mapMarkers(game));
  }
  view.render(pose, game, alpha, playing ? dt : 0);
  if (playing) {
    flightHud.setLesson(currentLesson());
    flightHud.setTilt(input.mode === 'touch' && input.tilt.steers, input.tilt.steering);
    flightHud.update(dt, game, view.zone, (p) => view.project(p));
    const { orientation } = pose;
    audio.update(
      dt,
      {
        position: pose.position,
        forward: localAxis(orientation, 0, 0, 1),
        up: localAxis(orientation, 0, 1, 0),
      },
      { danger: game.danger, boss: game.boss.alive, escape: game.stage === 'escape' },
    );
    finishedFor = game.stage === 'done' ? finishedFor + dt : 0;
    if (finishedFor > VICTORY_LAP) finish();
  }
  stats.frame(
    () =>
      `draw calls ${view.drawCalls}\ntriangles ${view.triangles}\nquality ${view.quality}\ninput ${input.mode}`,
  );
});

if (debug) {
  // Read-only peek for automated browser checks.
  Object.assign(window, {
    __game: {
      get game() {
        return game;
      },
      input,
      view,
      level,
      audio,
      snapPose,
    },
  });
}
