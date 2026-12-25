import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  sanitizeSettings,
  saveSettings,
} from '../src/core/settings';

const memory = (initial?: string) => {
  let value = initial ?? null;
  return { getItem: () => value, setItem: (_: string, v: string) => void (value = v) };
};

const broken = {
  getItem: (): string | null => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('full');
  },
};

describe('settings', () => {
  it('round-trips', () => {
    const store = memory();
    const settings = { ...DEFAULT_SETTINGS, invertY: true, sensitivity: 2 };
    saveSettings(settings, store);
    expect(loadSettings(store)).toEqual(settings);
  });

  it('survives broken storage and bad data', () => {
    expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(DEFAULT_SETTINGS, broken)).not.toThrow();
    expect(loadSettings(memory('{not json'))).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(memory('null'))).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps and type-checks each field', () => {
    const s = sanitizeSettings({ sensitivity: 99, invertY: 'yes', scheme: 'x', touch: 5 });
    expect(s).toMatchObject({ sensitivity: 3, invertY: false, scheme: 'auto' });
    expect(s.touch).toEqual(DEFAULT_SETTINGS.touch);
    expect(sanitizeSettings({ musicVolume: -3 }).musicVolume).toBe(0);
  });
});
