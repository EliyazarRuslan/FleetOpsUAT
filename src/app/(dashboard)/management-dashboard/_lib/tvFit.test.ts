import { describe, expect, it } from 'vitest';
import { tvScale, tvZoom } from './tvFit';

describe('tvZoom', () => {
  it('enlarges the type on wide wallboards, never shrinks it', () => {
    expect(tvZoom(1280)).toBe(1);
    expect(tvZoom(1440)).toBe(1);
    expect(tvZoom(1920)).toBeCloseTo(1.333, 2);
    expect(tvZoom(3840)).toBe(1.6);
  });

  it('falls back to 1 for an unmeasured stage', () => {
    expect(tvZoom(0)).toBe(1);
    expect(tvZoom(Number.NaN)).toBe(1);
  });
});

describe('tvScale', () => {
  it('shrinks a band taller than the screen so it fits', () => {
    expect(tvScale(800, 1600)).toBe(0.5);
  });

  it('leaves a band that already fits alone', () => {
    expect(tvScale(800, 600)).toBe(1);
  });

  it('never collapses to nothing', () => {
    expect(tvScale(100, 10_000)).toBe(0.4);
    expect(tvScale(800, 0)).toBe(1);
  });
});
