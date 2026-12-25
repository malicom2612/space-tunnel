import { describe, expect, it } from 'vitest';
import { QualityGovernor } from '../src/render/quality';
import { buildSurfaces, LAYER_COUNT } from '../src/render/surfaces';
import { buildLevelVisual } from '../src/world/levelVisual';
import { buildStation } from '../src/world/station';

describe('quality governor', () => {
  const run = (g: QualityGovernor, fps: number, seconds: number) => {
    for (let i = 0; i < fps * seconds; i++) g.frame(1 / fps);
  };

  it('leaves a fast device alone', () => {
    const g = new QualityGovernor('high');
    run(g, 60, 30);
    expect([g.quality, g.scale]).toEqual(['high', 1]);
  });

  it('steps down to the floor on a slow device, and stays there', () => {
    const g = new QualityGovernor('high');
    run(g, 20, 3);
    expect([g.quality, g.scale]).toEqual(['high', 0.75]);
    run(g, 20, 60);
    expect([g.quality, g.scale]).toEqual(['low', 0.55]);
  });

  it('ignores stalls', () => {
    const g = new QualityGovernor('medium');
    for (let i = 0; i < 100; i++) g.frame(1);
    expect(g.scale).toBe(1);
  });
});

describe('surface textures', () => {
  it('are deterministic and use the full layer set', () => {
    const a = buildSurfaces(64);
    expect(a.albedo.length).toBe(64 * 64 * 4 * LAYER_COUNT);
    expect(buildSurfaces(64).detail).toEqual(a.detail);
  });
});

describe('level visual', () => {
  const { chunks, lights } = buildLevelVisual(buildStation());

  it('is lit everywhere with finite values', () => {
    expect(lights.length).toBeGreaterThan(50);
    for (const { surface, neon } of chunks) {
      expect(surface.light.every((v) => Number.isFinite(v) && v > 0)).toBe(true);
      expect(surface.direction.every(Number.isFinite)).toBe(true);
      expect(neon.positions.every(Number.isFinite)).toBe(true);
    }
  });

  it('keeps chunks small enough to skip the far ones', () => {
    const size = chunks.map((c) => (c.surface.indices.length + c.neon.along.length) / 3);
    expect(Math.max(...size)).toBeLessThan(15_000);
  });
});
