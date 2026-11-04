// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PaletteGrid } from './PaletteGrid';

afterEach(cleanup);

describe('PaletteGrid', () => {
  it('moves the roving tab stop when value changes externally', () => {
    const { rerender } = render(<PaletteGrid value="paper-gold" onChange={() => {}} />);
    expect(screen.getByRole('radio', { name: 'Paper gold' }).getAttribute('tabindex')).toBe('0');
    rerender(<PaletteGrid value="teal-slate" onChange={() => {}} />);
    expect(screen.getByRole('radio', { name: 'Teal slate' }).getAttribute('tabindex')).toBe('0');
    expect(screen.getByRole('radio', { name: 'Paper gold' }).getAttribute('tabindex')).toBe('-1');
  });
});
