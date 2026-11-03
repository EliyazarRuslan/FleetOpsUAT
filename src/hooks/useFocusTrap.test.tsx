// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRef } from 'react';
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
