// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { THEMES } from '@/lib/theme/recipes';
import { LookTiles } from './LookTiles';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('LookTiles', () => {
  it('lists the seven standard looks in order, with no empty Special section', () => {
    render(<LookTiles value="mineral" mode="light" touchFirst={false} onChange={vi.fn()} />);
    const labels = ['Goldbell charcoal', 'Materialist brass', 'Vault green', 'Blush pink', 'Flint ink', 'Mineral teal', 'Dusk plum'];
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeInTheDocument();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(labels.length);
    radios.forEach((radio, i) => {
      expect(radio).toHaveAccessibleName(labels[i]);
      expect(radio).toHaveAttribute('type', 'radio');
    });
    expect(screen.getByRole('radio', { name: 'Mineral teal' })).toBeChecked();
    expect(screen.queryByText('Special')).toBeNull();
  });

  it('shares one name and moves the single tab stop on provider rollback', () => {
    const props = { mode: 'light', touchFirst: false, onChange: vi.fn() } as const;
    const { rerender } = render(<LookTiles value="mineral" {...props} />);
    const radios = screen.getAllByRole<HTMLInputElement>('radio');
    expect(radios[0].name).toBeTruthy();
    expect(new Set(radios.map(r => r.name)).size).toBe(1);
    expect(radios.filter(r => r.tabIndex === 0)).toEqual([radios[5]]);
    rerender(<LookTiles value="charcoal" {...props} />);
    expect(radios.filter(r => r.tabIndex === 0)).toEqual([radios[0]]);
    expect(radios[0]).toBeChecked();
  });

  it('defers Space and wraps both ways with the arrow keys', () => {
    const onChange = vi.fn();
    render(<LookTiles value="charcoal" mode="dark" touchFirst={false} onChange={onChange} />);
    const first = screen.getByRole('radio', { name: 'Goldbell charcoal' });
    const last = screen.getByRole('radio', { name: 'Dusk plum' });
    fireEvent.keyDown(last, { key: ' ' });
    expect(onChange).toHaveBeenCalledWith('plum', { animate: false, defer: true });
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: 'ArrowDown' });
    expect(first).toHaveFocus();
  });

  it('cycles into desktop-only Special in the same group and omits it on touch', ({ onTestFinished }) => {
    const vault = THEMES.find(t => t.id === 'vault')!;
    vault.special = vault.desktopOnly = true;
    onTestFinished(() => { delete vault.special; delete vault.desktopOnly; });
    const onChange = vi.fn();
    const props = { value: 'plum', mode: 'light', onChange } as const;
    const { rerender } = render(<LookTiles {...props} touchFirst={false} />);
    expect(screen.getByText('Special')).toHaveAttribute('aria-hidden', 'true');
    const plum = screen.getByRole<HTMLInputElement>('radio', { name: 'Dusk plum' });
    const special = screen.getByRole<HTMLInputElement>('radio', { name: 'Vault green' });
    expect(special.name).toBe(plum.name);
    fireEvent.keyDown(plum, { key: 'ArrowRight' });
    expect(special).toHaveFocus();
    expect(onChange).toHaveBeenCalledWith('vault', { animate: false, defer: true });
    rerender(<LookTiles {...props} touchFirst />);
    expect(screen.queryByText('Special')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Vault green' })).toBeNull();
  });
});
