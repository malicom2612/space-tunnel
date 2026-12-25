import { expect, it } from 'vitest';
import { createInputState } from '../src/input/inputState';
import { Game } from '../src/sim/game';
import { LESSONS, Training } from '../src/sim/training';
import { buildStation } from '../src/world/station';
import { Bot, play } from './bot';

const level = buildStation();
const helped = { easy: true, assist: { autoFire: true, aimAssist: true, strong: true } };

it.each([false, true])('every lesson can be finished with two thumbs (tilt: %s)', (tilt) => {
  const game = new Game(level, 1, new Training(level.arena));
  const run = play(game, new Bot(game, undefined, true, tilt), 8, helped);
  expect(run.finished).toBe(true);
  expect(game.training!.skipped).toBe(0);
  expect(game.player.health).toBe(100);
});

it('lessons can be skipped, and the mission afterwards is whole again', () => {
  const game = new Game(level, 1, new Training(level.arena));
  const input = createInputState();
  const options = { autoLevel: true, autoLevelStrength: 1.5 };
  for (let t = 0; t < 20 && game.stage !== 'done'; t += 1 / 60) {
    game.training!.skip(game.enemies, game.events);
    game.step(input, options, 1 / 60);
  }
  expect(game.stage).toBe('done');
  expect(game.training!.skipped).toBe(LESSONS.length);
  const mission = new Game(level, 1);
  expect(mission.stage).toBe('redKey');
  expect(mission.enemies.length).toBe(level.enemies.length);
  expect(mission.boss.state).toBe('asleep');
});
