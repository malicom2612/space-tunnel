export type Scheme = 'auto' | 'desktop' | 'touch' | 'gamepad';

export type QualityChoice = 'auto' | 'low' | 'medium' | 'high';

export type TiltMode = 'steer' | 'aim' | 'off';
export type Difficulty = 'auto' | 'easy' | 'normal';

export interface Settings {
  scheme: Scheme;
  sensitivity: number;
  invertY: boolean;
  invertRoll: boolean;
  autoLevel: boolean;
  autoLevelStrength: number;
  touch: {
    size: number;
    opacity: number;
    swap: boolean;
    /** Two thumbs and one button; false brings back every button. */
    simple: boolean;
    autoFire: boolean;
    aimAssist: boolean;
    /** steer = hold tilted to turn, aim = small movements fine-tune the sight. */
    tilt: TiltMode;
    tiltSensitivity: number;
    tiltInvertY: boolean;
    tiltInvertX: boolean;
  };
  /** auto = easy with the simple touch controls. */
  difficulty: Difficulty;
  quality: QualityChoice;
  /** Camera bank, cockpit sway and speed zoom. */
  cameraMotion: boolean;
  /** 0..1. */
  effectsVolume: number;
  musicVolume: number;
  showStats: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  scheme: 'auto',
  sensitivity: 1,
  invertY: false,
  invertRoll: false,
  autoLevel: true,
  autoLevelStrength: 1.5,
  touch: {
    size: 1,
    opacity: 0.65,
    swap: false,
    simple: true,
    autoFire: true,
    aimAssist: true,
    tilt: 'steer',
    tiltSensitivity: 1,
    tiltInvertY: false,
    tiltInvertX: false,
  },
  difficulty: 'auto',
  quality: 'auto',
  cameraMotion: true,
  effectsVolume: 0.8,
  musicVolume: 0.6,
  showStats: false,
};

export const LIMITS = {
  sensitivity: { min: 0.3, max: 3, step: 0.1 },
  autoLevelStrength: { min: 0.2, max: 5, step: 0.1 },
  size: { min: 0.7, max: 1.4, step: 0.05 },
  opacity: { min: 0.2, max: 1, step: 0.05 },
  tiltSensitivity: { min: 0.3, max: 3, step: 0.1 },
  volume: { min: 0, max: 1, step: 0.05 },
};

const KEY = 'space-tunnel:settings:v1';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Rebuild settings from untrusted data: wrong types fall back, numbers are clamped. */
export function sanitizeSettings(raw: unknown): Settings {
  const obj = (v: unknown) => (typeof v === 'object' && v ? (v as Record<string, unknown>) : {});
  const r = obj(raw);
  const t = obj(r.touch);
  const d = DEFAULT_SETTINGS;
  const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const num = (v: unknown, fallback: number, { min, max }: { min: number; max: number }) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  const schemes: Scheme[] = ['auto', 'desktop', 'touch', 'gamepad'];
  const tilts: TiltMode[] = ['steer', 'aim', 'off'];
  const difficulties: Difficulty[] = ['auto', 'easy', 'normal'];
  const qualities: QualityChoice[] = ['auto', 'low', 'medium', 'high'];
  return {
    scheme: schemes.includes(r.scheme as Scheme) ? (r.scheme as Scheme) : d.scheme,
    sensitivity: num(r.sensitivity, d.sensitivity, LIMITS.sensitivity),
    invertY: bool(r.invertY, d.invertY),
    invertRoll: bool(r.invertRoll, d.invertRoll),
    autoLevel: bool(r.autoLevel, d.autoLevel),
    autoLevelStrength: num(r.autoLevelStrength, d.autoLevelStrength, LIMITS.autoLevelStrength),
    touch: {
      size: num(t.size, d.touch.size, LIMITS.size),
      opacity: num(t.opacity, d.touch.opacity, LIMITS.opacity),
      swap: bool(t.swap, d.touch.swap),
      simple: bool(t.simple, d.touch.simple),
      autoFire: bool(t.autoFire, d.touch.autoFire),
      aimAssist: bool(t.aimAssist, d.touch.aimAssist),
      tilt: tilts.includes(t.tilt as TiltMode) ? (t.tilt as TiltMode) : d.touch.tilt,
      tiltSensitivity: num(t.tiltSensitivity, d.touch.tiltSensitivity, LIMITS.tiltSensitivity),
      tiltInvertY: bool(t.tiltInvertY, d.touch.tiltInvertY),
      tiltInvertX: bool(t.tiltInvertX, d.touch.tiltInvertX),
    },
    difficulty: difficulties.includes(r.difficulty as Difficulty)
      ? (r.difficulty as Difficulty)
      : d.difficulty,
    quality: qualities.includes(r.quality as QualityChoice)
      ? (r.quality as QualityChoice)
      : d.quality,
    cameraMotion: bool(r.cameraMotion, d.cameraMotion),
    effectsVolume: num(r.effectsVolume, d.effectsVolume, LIMITS.volume),
    musicVolume: num(r.musicVolume, d.musicVolume, LIMITS.volume),
    showStats: bool(r.showStats, d.showStats),
  };
}

// Storage can throw (private mode, blocked cookies, quota), and merely reading
// `localStorage` can throw too, so every access is guarded.
export function loadSettings(store?: Store): Settings {
  try {
    const text = (store ?? localStorage).getItem(KEY);
    return sanitizeSettings(text ? JSON.parse(text) : null);
  } catch {
    return sanitizeSettings(null);
  }
}

export function saveSettings(settings: Settings, store?: Store): void {
  try {
    (store ?? localStorage).setItem(KEY, JSON.stringify(settings));
  } catch {
    // Settings then last for this session only.
  }
}
