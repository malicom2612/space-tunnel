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

it.each([1, 2, 3])('two thumbs are enough with the simple touch controls (seed %i)', (seed) => {
  const game = new Game(buildStation(), seed);
  const extra = { easy: true, assist: { autoFire: true, aimAssist: true } };
  const run = play(game, new Bot(game, undefined, true), 20, extra);
  expect(run.finished).toBe(true);
  expect(run.minutes).toBeLessThan(13);
});

it.each([1, 2])('tilting the phone is enough to turn (seed %i)', (seed) => {
  const game = new Game(buildStation(), seed);
  const extra = { easy: true, assist: { autoFire: true, aimAssist: true, strong: true } };
  const run = play(game, new Bot(game, undefined, true, true), 20, extra);
  expect(run.finished).toBe(true);
  expect(run.minutes).toBeLessThan(13);
});
