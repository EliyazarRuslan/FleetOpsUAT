// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RowActions from './RowActions';

afterEach(cleanup);

describe('RowActions', () => {
  it('shows one primary action and hides the rest behind a labelled menu', () => {
    const update = vi.fn();
    const quote = vi.fn();
    render(<RowActions ariaLabel="Actions for PD2784Y" primary={{ label: 'Update', onClick: update }} items={[{ label: 'Quote', onClick: quote }, { label: 'History', onClick: vi.fn() }]} />);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByRole('menuitem', { name: 'Quote' })).toBeNull();

    const trigger = screen.getByRole('button', { name: 'Actions for PD2784Y' });
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Quote' }));
    expect(quote).toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes the menu on Escape', () => {
    render(<RowActions ariaLabel="Row actions" items={[{ label: 'History', onClick: vi.fn() }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('renders no trigger when there is nothing in the menu', () => {
    render(<RowActions ariaLabel="Row actions" primary={{ label: 'Reopen', onClick: vi.fn() }} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
