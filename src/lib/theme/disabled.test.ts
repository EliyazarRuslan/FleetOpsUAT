import { darkToken } from '../../../tests/design/resolve-token';
import { describe, expect, it } from 'vitest';
import { hex, parseHex, reach } from './color';
import { CHARCOAL_LIGHT } from './pinned';

describe('pinned disabled text', () => {
  it('darkens light-mode slate to clear every light surface', () => {
    const surfaces = ['#FFFFFF', '#F5F0EB', '#FCFAF7', '#E8E0D8'].map(parseHex);
    expect(CHARCOAL_LIGHT['--ds-text-disabled']).toBe(hex(reach(parseHex('#94A3B8'), surfaces, 4.6, -1)));
  });

  it('lightens dark-mode slate to clear every dark surface', () => {
    const surfaces = ['#111214', '#1A1B1E', '#222327', '#26282C'].map(parseHex);
    expect(darkToken('--color-disabled-fg')).toBe(hex(reach(parseHex('#6B7280'), surfaces, 4.6, 1)));
  });
});
