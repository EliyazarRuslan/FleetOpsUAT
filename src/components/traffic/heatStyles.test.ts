import { describe, expect, it } from 'vitest';
import { HEAT_GRADIENT, heatGradientCss } from './heatStyles';

describe('heatGradientCss', () => {
  it('draws the legend from the same stops the heat layer uses', () => {
    const css = heatGradientCss();
    for (const [stop, color] of Object.entries(HEAT_GRADIENT)) {
      expect(css).toContain(`${color} ${Math.round(Number(stop) * 100)}%`);
    }
    expect(css.startsWith('linear-gradient(to right, ')).toBe(true);
  });
});
