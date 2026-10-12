import { describe, expect, it } from 'vitest';
import { menuGeometry, realOptionCount, tooFewOptions } from './selectModel';

const opts = [{ value: '', label: 'All CCEs' }, { value: 'a', label: 'Alice' }];

describe('tooFewOptions', () => {
  it('ignores the reset row when counting', () => {
    expect(realOptionCount(opts)).toBe(1);
    expect(tooFewOptions(opts, 2, '')).toBe(true);
  });
  it('never hides while a value is selected', () => {
    expect(tooFewOptions(opts, 2, 'a')).toBe(false);
  });
  it('is off without a threshold', () => {
    expect(tooFewOptions(opts, undefined, '')).toBe(false);
  });
});

describe('menuGeometry', () => {
  const vp = { width: 1200, height: 800 };
  it('lets the menu be wider than a narrow trigger', () => {
    const g = menuGeometry({ top: 100, bottom: 136, left: 40, width: 120 }, vp, 200);
    expect(g.minWidth).toBe(120);
    expect(g.maxWidth).toBe(384);
    expect(g.left).toBe(40);
    expect(g.up).toBe(false);
  });
  it('shifts left so a wide menu stays on screen', () => {
    const g = menuGeometry({ top: 100, bottom: 136, left: 1100, width: 80 }, vp, 200);
    expect(g.left).toBe(1200 - 384 - 8);
  });
  it('flips above when there is no room below', () => {
    const g = menuGeometry({ top: 700, bottom: 736, left: 40, width: 120 }, vp, 300);
    expect(g.up).toBe(true);
    expect(g.top).toBe(694);
  });
});
