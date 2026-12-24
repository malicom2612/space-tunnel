import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { FixedStepper } from './core/loop';
import { createInputState } from './input/inputState';
import { View } from './render/view';
import { Bolts } from './sim/bolts';
import { createShip, stepShip } from './sim/ship';
import { StatsHud } from './ui/hud';
import './ui/styles.css';
import { Minimap } from './ui/minimap';
import { buildTestLevel } from './world/testLevel';

// Temporary keys until the input schemes land.
const level = buildTestLevel();
const ui = document.getElementById('ui')!;
const view = new View(document.getElementById('game') as HTMLCanvasElement);
view.setLevel(level.mesh);
const stats = new StatsHud(ui);
const minimap = new Minimap(ui, level.rings);
ui.insertAdjacentHTML('beforeend', '<div class="crosshair"></div>');
const ship = createShip(level.start);
const bolts = new Bolts();
const input = createInputState();
const keys = new Set<string>();

window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'Backquote') stats.toggle();
  if (e.code === 'KeyV') view.thirdPerson = !view.thirdPerson;
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('resize', () => view.resize());

const axis = (plus: string, minus: string) => Number(keys.has(plus)) - Number(keys.has(minus));
const previous = { position: ship.position.clone(), orientation: ship.orientation.clone() };
const pose = { position: new Vector3(), orientation: new Quaternion() };
const stepper = new FixedStepper((dt) => {
  previous.position.copyFrom(ship.position);
  previous.orientation.copyFrom(ship.orientation);
  input.moveX = axis('KeyD', 'KeyA');
  input.moveY = axis('Space', 'KeyC');
  input.moveZ = axis('KeyW', 'KeyS');
  input.yaw = axis('ArrowRight', 'ArrowLeft');
  input.pitch = axis('ArrowUp', 'ArrowDown');
  input.roll = axis('KeyE', 'KeyQ');
  input.fire = keys.has('KeyF');
  stepShip(ship, input, { autoLevel: true, autoLevelStrength: 1.5 }, level.mesh.triangles, dt);
  bolts.step(ship, input.fire, level.mesh.triangles, dt);
});

let last = performance.now();
view.engine.runRenderLoop(() => {
  const now = performance.now();
  const alpha = stepper.advance((now - last) / 1000);
  last = now;
  Vector3.LerpToRef(previous.position, ship.position, alpha, pose.position);
  Quaternion.SlerpToRef(previous.orientation, ship.orientation, alpha, pose.orientation);
  view.render(pose, bolts.active);
  minimap.draw(ship);
  stats.frame(() => `draw calls ${view.drawCalls}`);
});
