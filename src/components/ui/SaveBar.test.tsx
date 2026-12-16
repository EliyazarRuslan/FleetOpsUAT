// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import SaveBar from './SaveBar';

afterEach(cleanup);

it.each(['auto', 'staged'] as const)('uses an opaque floating surface in %s mode', (mode) => {
  render(<SaveBar mode={mode} count={1} saving={false} />);
  const bar = screen.getByRole('status');
  expect(bar.classList).toContain('bg-surface-raised');
  expect(bar.className).not.toMatch(/bg-\S+\/\d+|backdrop-blur/);
});

describe('SaveBar staged mode', () => {
  it('stays hidden with nothing staged', () => {
    const { container } = render(<SaveBar mode="staged" count={0} saving={false} onSave={() => {}} onDiscard={() => {}} />);
    expect(container.innerHTML).toBe("");
  });

  it('shows the pending count with Save and Discard', () => {
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    render(<SaveBar mode="staged" count={3} saving={false} onSave={onSave} onDiscard={onDiscard} />);
    expect(screen.getByText('3 unsaved changes')).toBeTruthy();
    for (const name of ['Save changes', 'Discard']) {
      const button = screen.getByRole('button', { name });
      expect(button.dataset.size).toBe('md');
      fireEvent.click(button);
    }
    expect(onSave).toHaveBeenCalledOnce();
    expect(onDiscard).toHaveBeenCalledOnce();
  });

  it('keeps the error visible with both actions', () => {
    render(<SaveBar mode="staged" count={1} saving={false} error="Failed to save" onSave={() => {}} onDiscard={() => {}} />);
    expect(screen.getByRole('alert').textContent).toContain('Failed to save');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  });

  it('renders in flow (not fixed) when placed inline', () => {
    render(<SaveBar mode="staged" placement="inline" count={1} saving={false} onSave={() => {}} onDiscard={() => {}} />);
    expect(screen.getByRole('status').className).not.toContain('fixed');
  });
});

describe('SaveBar auto mode (unchanged)', () => {
  it('still reads Auto-saving and has no Discard button', () => {
    render(<SaveBar count={2} saving={false} onSave={() => {}} onDiscard={() => {}} />);
    expect(screen.getByText('Auto-saving…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
  });
});
