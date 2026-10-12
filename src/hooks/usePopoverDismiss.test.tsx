// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { useRef, useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { usePopoverDismiss } from './usePopoverDismiss';

afterEach(cleanup);

function Menu() {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  usePopoverDismiss(open, { onClose: () => setOpen(false), triggerRef, panelRef });
  return (
    <>
      <button ref={triggerRef} type="button" onClick={() => setOpen(true)}>Account</button>
      <button type="button">Elsewhere</button>
      {open && (
        <div ref={panelRef} role="menu">
          <button type="button" role="menuitem">Sign out</button>
        </div>
      )}
    </>
  );
}

describe('usePopoverDismiss', () => {
  it('moves focus into the panel on open', () => {
    render(<Menu />);
    fireEvent.click(screen.getByText('Account'));
    expect(document.activeElement).toBe(screen.getByRole('menuitem'));
  });

  it('Escape closes and returns focus to the trigger, wherever focus is', () => {
    render(<Menu />);
    const trigger = screen.getByText('Account');
    fireEvent.click(trigger);
    screen.getByText('Elsewhere').focus();
    fireEvent.keyDown(screen.getByText('Elsewhere'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('ignores other keys', () => {
    render(<Menu />);
    fireEvent.click(screen.getByText('Account'));
    fireEvent.keyDown(screen.getByRole('menuitem'), { key: 'a' });
    expect(screen.getByRole('menu')).toBeTruthy();
  });
});
