import { describe, expect, it } from 'vitest';
import { fitTabs } from './fitTabs';

const GAP = 4;

describe('fitTabs', () => {
  it('shows every tab when they all fit', () => {
    expect(fitTabs({ widths: [80, 80, 80], available: 400, moreWidth: 70, gap: GAP, activeIndex: 0 }))
      .toEqual({ visible: [0, 1, 2], overflow: [] });
  });

  it('moves the tabs that do not fit into More, leaving room for the More button', () => {
    // All three: 248 > 220. Two + More: 80+4+80+4+70 = 238 > 220. One + More: 154 fits.
    expect(fitTabs({ widths: [80, 80, 80], available: 220, moreWidth: 70, gap: GAP, activeIndex: 0 }))
      .toEqual({ visible: [0], overflow: [1, 2] });
  });

  it('keeps the active tab visible by swapping it into the last visible slot', () => {
    expect(fitTabs({ widths: [80, 80, 80, 80], available: 260, moreWidth: 70, gap: GAP, activeIndex: 3 }))
      .toEqual({ visible: [0, 3], overflow: [1, 2] });
  });

  it('drops more inline tabs when the active tab is wider than the slot it takes', () => {
    // First three + More fit (322 <= 330), but swapping in the 160px active tab
    // would need 402. Keep the first tab + active + More: 80+4+160+4+70 = 318.
    expect(fitTabs({ widths: [80, 80, 80, 160], available: 330, moreWidth: 70, gap: GAP, activeIndex: 3 }))
      .toEqual({ visible: [0, 3], overflow: [1, 2] });
  });

  it('always shows at least one tab', () => {
    expect(fitTabs({ widths: [300, 80], available: 100, moreWidth: 70, gap: GAP, activeIndex: 0 }))
      .toEqual({ visible: [0], overflow: [1] });
  });

  it('shows everything before the first measurement', () => {
    expect(fitTabs({ widths: [], available: 0, moreWidth: 0, gap: GAP, activeIndex: 0, count: 3 }))
      .toEqual({ visible: [0, 1, 2], overflow: [] });
  });
});
