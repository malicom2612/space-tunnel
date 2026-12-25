import { expect, it } from 'vitest';
import { Game } from '../src/sim/game';
import { buildStation } from '../src/world/station';
import { Bot, play } from './bot';

// The bot flies the direct route and skips the optional rooms; people take longer.
it.each([1, 2, 3])('the level can be finished in the planned time (seed %i)', (seed) => {
  const game = new Game(buildStation(), seed);
  const run = play(game, new Bot(game));
  expect(run.finished).toBe(true);
  expect(Object.keys(run.stages)).toEqual([
    'redKey',
    'redDoor',
    'blueKey',
    'blueDoor',
    'core',
    'boss',
    'escape',
    'done',
  ]);
  expect(run.minutes).toBeGreaterThan(5);
  expect(run.minutes).toBeLessThan(13);
});
