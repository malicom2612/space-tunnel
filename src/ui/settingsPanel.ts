import { DEFAULT_SETTINGS, LIMITS, sanitizeSettings, type Settings } from '../core/settings';

type Path = keyof Omit<Settings, 'touch'> | `touch.${keyof Settings['touch']}`;

type Field =
  | { path: Path; label: string; type: 'toggle' }
  | { path: Path; label: string; type: 'range'; min: number; max: number; step: number }
  | { path: Path; label: string; type: 'select'; options: string[] };

const FIELDS: Field[] = [
  {
    path: 'scheme',
    label: 'Controls',
    type: 'select',
    options: ['auto', 'desktop', 'touch', 'gamepad'],
  },
  { path: 'sensitivity', label: 'Look sensitivity', type: 'range', ...LIMITS.sensitivity },
  { path: 'invertY', label: 'Invert Y', type: 'toggle' },
  { path: 'invertRoll', label: 'Invert roll', type: 'toggle' },
  { path: 'autoLevel', label: 'Auto-level', type: 'toggle' },
  {
    path: 'autoLevelStrength',
    label: 'Auto-level strength',
    type: 'range',
    ...LIMITS.autoLevelStrength,
  },
  { path: 'touch.simple', label: 'Simple touch controls', type: 'toggle' },
  { path: 'touch.autoFire', label: 'Touch: automatic fire', type: 'toggle' },
  { path: 'touch.aimAssist', label: 'Touch: aim assist', type: 'toggle' },
  {
    path: 'touch.tilt',
    label: 'Tilting the phone',
    type: 'select',
    options: ['steer', 'aim', 'off'],
  },
  {
    path: 'touch.tiltSensitivity',
    label: 'Tilt sensitivity',
    type: 'range',
    ...LIMITS.tiltSensitivity,
  },
  { path: 'touch.tiltInvertY', label: 'Invert tilt up / down', type: 'toggle' },
  { path: 'touch.tiltInvertX', label: 'Invert tilt left / right', type: 'toggle' },
  {
    path: 'difficulty',
    label: 'Difficulty',
    type: 'select',
    options: ['auto', 'easy', 'normal'],
  },
  { path: 'touch.size', label: 'Touch control size', type: 'range', ...LIMITS.size },
  { path: 'touch.opacity', label: 'Touch control opacity', type: 'range', ...LIMITS.opacity },
  { path: 'touch.swap', label: 'Joystick on the right', type: 'toggle' },
  { path: 'effectsVolume', label: 'Sound volume', type: 'range', ...LIMITS.volume },
  { path: 'musicVolume', label: 'Music volume', type: 'range', ...LIMITS.volume },
  {
    path: 'quality',
    label: 'Graphics quality',
    type: 'select',
    options: ['auto', 'low', 'medium', 'high'],
  },
  { path: 'cameraMotion', label: 'Camera motion', type: 'toggle' },
  { path: 'showStats', label: 'Show FPS', type: 'toggle' },
];

function lookup(settings: Settings, path: Path): [Record<string, unknown>, string] {
  const target = path.startsWith('touch.') ? settings.touch : settings;
  return [target as unknown as Record<string, unknown>, path.replace('touch.', '')];
}

/** HTML form over Settings; reports every change immediately. */
export function createSettingsPanel(
  initial: Settings,
  onChange: (settings: Settings) => void,
): { element: HTMLElement; set(settings: Settings): void } {
  let settings = sanitizeSettings(initial);
  const panel = document.createElement('div');
  panel.className = 'settings';
  const refreshers: (() => void)[] = [];

  for (const field of FIELDS) {
    const row = document.createElement('label');
    row.textContent = field.label;
    const input = document.createElement(field.type === 'select' ? 'select' : 'input');
    const output = document.createElement('output');
    if (field.type === 'select') {
      for (const option of field.options) input.append(new Option(option, option));
    } else if (input instanceof HTMLInputElement) {
      input.type = field.type === 'toggle' ? 'checkbox' : 'range';
      if (field.type === 'range') {
        input.min = String(field.min);
        input.max = String(field.max);
        input.step = String(field.step);
      }
    }
    const refresh = () => {
      const [target, key] = lookup(settings, field.path);
      if (field.type === 'toggle') (input as HTMLInputElement).checked = Boolean(target[key]);
      else input.value = String(target[key]);
      output.textContent = field.type === 'range' ? Number(target[key]).toFixed(2) : '';
    };
    input.addEventListener('input', () => {
      const [target, key] = lookup(settings, field.path);
      target[key] =
        field.type === 'toggle'
          ? (input as HTMLInputElement).checked
          : field.type === 'range'
            ? Number(input.value)
            : input.value;
      settings = sanitizeSettings(settings);
      refresh();
      onChange(settings);
    });
    refresh();
    refreshers.push(refresh);
    row.append(input, output);
    panel.appendChild(row);
  }

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.textContent = 'Reset to defaults';
  reset.addEventListener('click', () => {
    settings = sanitizeSettings(DEFAULT_SETTINGS);
    refreshers.forEach((r) => r());
    onChange(settings);
  });
  panel.appendChild(reset);
  return {
    element: panel,
    /** Show settings that were changed elsewhere. */
    set(next) {
      settings = sanitizeSettings(next);
      refreshers.forEach((r) => r());
    },
  };
}
