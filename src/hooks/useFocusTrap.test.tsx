// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRef, useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useFocusTrap } from './useFocusTrap';

afterEach(cleanup);

function Trap({ onEscape, children, label = 'trap' }: { onEscape: () => void; children: React.ReactNode; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(true, ref, { onEscape });
  return (
    <div ref={ref} aria-label={label} role="group">
      {children}
    </div>
  );
}

describe('useFocusTrap initial focus', () => {
  it('focuses the first form field rather than the first button', () => {
    render(
      <Trap onEscape={() => {}}>
        <button type="button">Close</button>
        <input aria-label="Plate" />
      </Trap>,
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Plate'));
  });

  it('skips read-only and hidden inputs', () => {
    render(
      <Trap onEscape={() => {}}>
        <input type="hidden" />
        <input aria-label="Owner" readOnly />
        <select aria-label="Type"><option>A</option></select>
      </Trap>,
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Type'));
  });

  it('falls back to the first focusable when there are no fields', () => {
    render(
      <Trap onEscape={() => {}}>
        <button type="button">Only</button>
      </Trap>,
    );
    expect(document.activeElement).toBe(screen.getByText('Only'));
  });

  it('honours data-autofocus', () => {
    render(
      <Trap onEscape={() => {}}>
        <input aria-label="First" />
        <input aria-label="Second" data-autofocus />
      </Trap>,
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Second'));
  });
});

describe('useFocusTrap Escape', () => {
  it('closes even when an inner element stops keydown propagation', () => {
    const onEscape = vi.fn();
    render(
      <Trap onEscape={onEscape}>
        <div onKeyDown={(e) => e.stopPropagation()}>
          <input aria-label="Inner" />
        </div>
      </Trap>,
    );
    fireEvent.keyDown(screen.getByLabelText('Inner'), { key: 'Escape' });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it('leaves Escape to an open combobox inside the trap', () => {
    const onEscape = vi.fn();
    render(
      <Trap onEscape={onEscape}>
        <input aria-label="Combo" role="combobox" aria-expanded="true" aria-controls="combo-list" />
      </Trap>,
    );
    fireEvent.keyDown(screen.getByLabelText('Combo'), { key: 'Escape' });
    expect(onEscape).not.toHaveBeenCalled();
  });

  it('leaves Escape to an open menu that has focus', () => {
    const onEscape = vi.fn();
    render(
      <Trap onEscape={onEscape}>
        <div role="menu">
          <button type="button" role="menuitem">Item</button>
        </div>
      </Trap>,
    );
    fireEvent.keyDown(screen.getByRole('menuitem'), { key: 'Escape' });
    expect(onEscape).not.toHaveBeenCalled();
  });

  it('only the top-most trap handles Escape when traps are stacked', () => {
    const outer = vi.fn();
    const inner = vi.fn();
    render(
      <Trap onEscape={outer} label="outer">
        <input aria-label="Outer field" />
        <Trap onEscape={inner} label="inner">
          <input aria-label="Inner field" />
        </Trap>
      </Trap>,
    );
    fireEvent.keyDown(screen.getByLabelText('Inner field'), { key: 'Escape' });
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });
});

function RovingTrap({ active, onEscape }: { active: boolean; onEscape?: () => void }) {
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

function RovingHarness({ onEscape }: { onEscape?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen((o) => !o)}>opener</button>
      <RovingTrap active={open} onEscape={onEscape ?? (() => setOpen(false))} />
    </>
  );
}

const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey });

describe('useFocusTrap roving tabindex', () => {
  it('moves initial focus to the first tabbable element, skipping tabindex=-1', () => {
    render(<RovingHarness />);
    fireEvent.click(screen.getByText('opener'));
    expect(document.activeElement).toBe(screen.getByText('dark'));
  });

  it('wraps Tab and Shift+Tab within the tabbable elements only', () => {
    render(<RovingHarness />);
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
    render(<RovingHarness />);
    fireEvent.click(screen.getByText('opener'));
    screen.getByText('light').focus();
    tab(true);
    expect(document.activeElement).toBe(screen.getByText('reset'));
  });

  it('calls onEscape on Escape', () => {
    const onEscape = vi.fn();
    render(<RovingHarness onEscape={onEscape} />);
    fireEvent.click(screen.getByText('opener'));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it('restores focus to the opener when deactivated', () => {
    render(<RovingHarness />);
    const opener = screen.getByText('opener');
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByText('dark'));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(document.activeElement).toBe(opener);
  });
});
