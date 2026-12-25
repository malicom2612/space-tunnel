import type { InputMode } from '../input/options';
import type { LessonId } from '../sim/training';
import type { TouchHelp } from './screens';

const TITLES: Record<LessonId, string> = {
  fly: 'Fly forward',
  turn: 'Turn left and right',
  climb: 'Look up and down',
  course: 'Fly the course',
  laser: 'Use the laser',
  moving: 'Moving targets',
  missiles: 'Use missiles',
};

type Scheme = 'tilt' | 'drag' | 'desktop' | 'gamepad';

const HINTS: Record<LessonId, Record<Scheme, string>> = {
  fly: {
    tilt: 'Push the left stick up and fly through the rings',
    drag: 'Push the left stick up and fly through the rings',
    desktop: 'Hold W and fly through the rings',
    gamepad: 'Push the left stick up and fly through the rings',
  },
  turn: {
    tilt: 'Lower one side of the phone to turn there. Level stops. Hold the sight on the light',
    drag: 'Drag on the right side to turn. Hold the sight on the light',
    desktop: 'Move the mouse to turn. Hold the sight on the light',
    gamepad: 'Turn with the right stick. Hold the sight on the light',
  },
  climb: {
    tilt: 'Tip the top of the phone to you to look up, away to look down. Level is the horizon',
    drag: 'Drag up and down. Hold the sight on the light',
    desktop: 'Move the mouse up and down. Hold the sight on the light',
    gamepad: 'Right stick up and down. Hold the sight on the light',
  },
  course: {
    tilt: 'Look at the next ring and push the stick: you fly where you look',
    drag: 'Look at the next ring and push the stick: you fly where you look',
    desktop: 'Look at the next ring and hold W: you fly where you look',
    gamepad: 'Look at the next ring and push the left stick',
  },
  laser: {
    tilt: 'Bring the sight near a drone',
    drag: 'Bring the sight near a drone',
    desktop: 'Aim at a drone and hold the left button',
    gamepad: 'Aim at a drone and hold A',
  },
  moving: {
    tilt: 'Follow them with small tilts',
    drag: 'Follow them with small drags',
    desktop: 'Aim a little ahead of them',
    gamepad: 'Aim a little ahead of them',
  },
  missiles: {
    tilt: 'The laser is empty. Get a lock and press AMMO',
    drag: 'The laser is empty. Get a lock and press AMMO',
    desktop: 'The laser is empty. Get a lock and press the right button',
    gamepad: 'The laser is empty. Get a lock and press B',
  },
};

export function lessonTitle(lesson: LessonId): string {
  return TITLES[lesson];
}

export function lessonHint(lesson: LessonId, mode: InputMode, touch: TouchHelp): string {
  const scheme = mode === 'touch' ? (touch.tilt === 'steer' ? 'tilt' : 'drag') : mode;
  const manual = mode === 'touch' && !(touch.simple && touch.autoFire);
  const fires = lesson === 'laser' || lesson === 'moving';
  if (fires && mode === 'touch') {
    return `${HINTS[lesson][scheme]}. ${manual ? 'Hold FIRE' : 'The laser fires by itself'}`;
  }
  return HINTS[lesson][scheme];
}
