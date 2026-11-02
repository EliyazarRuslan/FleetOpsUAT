// @vitest-environment jsdom
import React, { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useFocusTrap } from './useFocusTrap';

afterEach(cleanup);

function Trap({ active, onEscape }: { active: boolean; onEscape?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(active, ref, { onEscape });
  if (!active) return null;
  return (
    <div ref={ref}>
      {/* Roving-tabindex radios: only the checked one is tabbable. */}
      <button type="button" tabIndex={-1}>light</button>
      <button type="button" tabIndex={0}>dark</button>
      <button type="button" tabIndex={-1}>system</button>
      <button type="button" disabled>disabled</button>
      <button type="button">reset</button>
    </div>
  );
}

function Harness({ onEscape }: { onEscape?: () => void }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen((o) => !o)}>opener</button>
      <Trap active={open} onEscape={onEscape ?? (() => setOpen(false))} />
    </>
  );
}

const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey });

describe('useFocusTrap', () => {
  it('moves initial focus to the first tabbable element, skipping tabindex=-1', () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('opener'));
    expect(document.activeElement).toBe(screen.getByText('dark'));
  });

  it('wraps Tab and Shift+Tab within the tabbable elements only', () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('opener'));
    const dark = screen.getByText('dark');
    const reset = screen.getByText('reset');

    reset.focus();
    tab();
    expect(document.activeElement).toBe(dark);

    dark.focus();
    tab(true);
    expect(document.activeElement).toBe(reset);
  });

  it('wraps Shift+Tab from a non-tabbable element focused before the first tabbable', () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('opener'));
    screen.getByText('light').focus();
    tab(true);
    expect(document.activeElement).toBe(screen.getByText('reset'));
  });

  it('calls onEscape on Escape', () => {
    const onEscape = vi.fn();
    render(<Harness onEscape={onEscape} />);
    fireEvent.click(screen.getByText('opener'));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it('restores focus to the opener when deactivated', () => {
    render(<Harness />);
    const opener = screen.getByText('opener');
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByText('dark'));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(document.activeElement).toBe(opener);
  });
});
