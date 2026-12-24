import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { FixedStepper } from './core/loop';
import { InputManager } from './input/manager';
import { loadSettings, saveSettings } from './core/settings';
import { View } from './render/view';
import { Bolts } from './sim/bolts';
import { createShip, stepShip } from './sim/ship';
import { StatsHud } from './ui/hud';
import './ui/styles.css';
import { Minimap } from './ui/minimap';
import { createSettingsPanel } from './ui/settingsPanel';
import { buildTestLevel } from './world/testLevel';

const level = buildTestLevel();
const ui = document.getElementById('ui')!;
const view = new View(document.getElementById('game') as HTMLCanvasElement);
view.setLevel(level.mesh);
const stats = new StatsHud(ui);
const minimap = new Minimap(ui, level.rings);
ui.insertAdjacentHTML('beforeend', '<div class="crosshair"></div>');
const ship = createShip(level.start);
const bolts = new Bolts();
const canvas = view.engine.getRenderingCanvas()!;
let settings = loadSettings();

const drawer = document.createElement('div');
drawer.className = 'drawer';
drawer.hidden = true;
const openSettings = (open: boolean) => {
  drawer.hidden = !open;
  if (open) document.exitPointerLock?.();
  input.setEnabled(!open);
};

const input = new InputManager(canvas, ui, settings, {
  pause: () => openSettings(Boolean(drawer.hidden)),
  toggleView: () => (view.thirdPerson = !view.thirdPerson),
  modeChanged: () => {},
});
input.setEnabled(true);

const applySettings = () => {
  input.apply(settings);
  stats.visible = settings.showStats || new URLSearchParams(location.search).has('debug');
};
drawer.appendChild(
  createSettingsPanel(settings, (next) => {
    settings = next;
    saveSettings(settings);
    applySettings();
  }),
);
const done = document.createElement('button');
done.textContent = 'Done';
done.addEventListener('click', () => openSettings(false));
drawer.appendChild(done);

const topbar = document.createElement('div');
topbar.className = 'topbar';
topbar.innerHTML = '<button type="button">Menu</button><button type="button">View</button>';
topbar.children[0]!.addEventListener('click', () => openSettings(true));
topbar.children[1]!.addEventListener('click', () => (view.thirdPerson = !view.thirdPerson));
ui.append(topbar, drawer);
applySettings();
window.addEventListener('keydown', (e) => {
  if (e.code === 'Backquote') stats.toggle();
});
window.addEventListener('resize', () => view.resize());

const previous = { position: ship.position.clone(), orientation: ship.orientation.clone() };
const pose = { position: new Vector3(), orientation: new Quaternion() };
const stepper = new FixedStepper((dt) => {
  if (!drawer.hidden) return;
  previous.position.copyFrom(ship.position);
  previous.orientation.copyFrom(ship.orientation);
  stepShip(ship, input.state, settings, level.mesh.triangles, dt);
  bolts.step(ship, input.state.fire, level.mesh.triangles, dt);
});

let last = performance.now();
view.engine.runRenderLoop(() => {
  const now = performance.now();
  input.poll();
  const alpha = stepper.advance((now - last) / 1000);
  last = now;
  Vector3.LerpToRef(previous.position, ship.position, alpha, pose.position);
  Quaternion.SlerpToRef(previous.orientation, ship.orientation, alpha, pose.orientation);
  view.render(pose, bolts.active);
  minimap.draw(ship);
  stats.frame(() => `draw calls ${view.drawCalls}\ninput ${input.mode}`);
});
