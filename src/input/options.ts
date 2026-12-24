import type { InputState } from './inputState';

export type InputMode = 'desktop' | 'touch' | 'gamepad';

export interface LookOptions {
  sensitivity: number;
  invertY: boolean;
  invertRoll: boolean;
}

/** User preferences applied the same way to every scheme. */
export function applyLookOptions(state: InputState, o: LookOptions): void {
  const pitchSign = o.invertY ? -1 : 1;
  state.lookYaw *= o.sensitivity;
  state.lookPitch *= o.sensitivity * pitchSign;
  state.yaw *= o.sensitivity;
  state.pitch *= o.sensitivity * pitchSign;
  if (o.invertRoll) state.roll = -state.roll;
}
