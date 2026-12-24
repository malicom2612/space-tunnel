import './ui/styles.css';
import { FixedStepper } from './core/loop';
import { StatsHud } from './ui/hud';

const stats = new StatsHud(document.getElementById('ui')!);
let simSteps = 0;
const stepper = new FixedStepper(() => simSteps++);
let last = performance.now();

window.addEventListener('keydown', (e) => {
  if (e.code === 'Backquote') stats.toggle();
});

function frame(now: number): void {
  stepper.advance((now - last) / 1000);
  last = now;
  stats.frame(() => `sim steps ${simSteps}`);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
