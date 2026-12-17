// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ModeRadioGroup } from './ModeRadioGroup';

afterEach(cleanup);

describe('ModeRadioGroup', () => {
  it('labels Appearance and puts only the checked mode in the tab order', () => {
    render(<ModeRadioGroup value="dark" onChange={() => {}} />);
    expect(screen.getByRole('radiogroup', { name: 'Appearance' })).toBeInTheDocument();
    expect(screen.getAllByRole('radio').map(r => r.tabIndex)).toEqual([-1, 0, -1]);
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(screen.getByText('System')).toBeVisible();
  });

  it('wraps and selects with arrows, then switches back to immediate pointer saves', () => {
    const onChange = vi.fn();
    render(<ModeRadioGroup value="light" onChange={onChange} />);
    const light = screen.getByRole('radio', { name: 'Light' });
    fireEvent.keyDown(light, { key: 'ArrowLeft' });
    const system = screen.getByRole('radio', { name: 'Match system' });
    expect(system).toHaveFocus();
    expect(onChange).toHaveBeenCalledWith('system', { animate: false, defer: true });
    fireEvent.keyDown(system, { key: 'ArrowDown' });
    expect(light).toHaveFocus();
    fireEvent.click(system);
    expect(onChange).toHaveBeenLastCalledWith('system');
  });
});
