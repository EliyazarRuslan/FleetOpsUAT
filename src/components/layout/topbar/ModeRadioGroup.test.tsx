// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ModeRadioGroup } from './ModeRadioGroup';

afterEach(cleanup);

describe('ModeRadioGroup', () => {
  it('puts only the checked mode in the tab order', () => {
    render(<ModeRadioGroup value="dark" onChange={() => {}} />);
    expect(screen.getAllByRole('radio').map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
  });
  it('arrow keys move focus without selecting; click selects', () => {
    const onChange = vi.fn();
    render(<ModeRadioGroup value="light" onChange={onChange} />);
    const light = screen.getByRole('radio', { name: 'Light' });
    light.focus();
    fireEvent.keyDown(light, { key: 'ArrowLeft' });
    const system = screen.getByRole('radio', { name: 'System' });
    expect(document.activeElement).toBe(system);
    expect(system.tabIndex).toBe(0);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(system);
    expect(onChange).toHaveBeenCalledWith('system');
  });
});
