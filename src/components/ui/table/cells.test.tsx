// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Dialog from '../Dialog';
import { TruncCell } from './cells';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function measure(scrollWidth: number) {
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(scrollWidth);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(100);
}

const name = 'Extended vehicle workshop name';

it('an overflowing TruncCell is focusable and names its full text', () => {
  measure(101);
  render(<TruncCell text={name} />);
  const cell = screen.getByText(name);
  expect(cell.tabIndex).toBe(0);
  expect(cell.className).toContain('[@media(pointer:coarse)]:whitespace-normal');
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.focus(cell);
  const tooltip = screen.getByRole('tooltip');
  expect(tooltip.parentElement).toBe(cell.parentElement);
  expect(cell.textContent).toBe(name);
  expect(tooltip.textContent).toBe(name);
  expect(cell.getAttribute('aria-describedby')).toBe(tooltip.id);
  fireEvent.keyDown(cell, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.blur(cell);
  fireEvent.mouseEnter(cell);
  expect(screen.getByRole('tooltip').textContent).toBe(name);
  fireEvent.mouseLeave(cell);
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.focus(cell);
  fireEvent.blur(cell);
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('a fitting TruncCell is not focusable', () => {
  measure(100);
  render(<TruncCell text={name} />);
  const cell = screen.getByText(name);
  expect(cell.hasAttribute('tabindex')).toBe(false);
  fireEvent.mouseEnter(cell);
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('an id cell never truncates or wraps', () => {
  measure(150);
  render(<TruncCell text="OBU-12345" nowrap />);
  const cell = screen.getByText('OBU-12345');
  expect(cell.className).toContain('whitespace-nowrap');
  expect(cell.className).not.toContain('truncate');
  expect(cell.hasAttribute('tabindex')).toBe(false);
});

it('removes the tab stop and tooltip when the text fits after a resize', () => {
  let resize!: () => void;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  measure(110);
  render(<TruncCell text={name} />);
  const cell = screen.getByText(name);
  fireEvent.focus(cell);
  expect(screen.getByRole('tooltip')).toBeTruthy();
  measure(90);
  act(() => resize());
  expect(cell.hasAttribute('tabindex')).toBe(false);
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it.each(['focus', 'hover'])('dismisses a %s tooltip before the enclosing dialog', (trigger) => {
  measure(150);
  const onClose = vi.fn();
  render(<Dialog isOpen ariaLabel="Details" onClose={onClose}>
    <button type="button">Action</button>
    <TruncCell text={name} />
  </Dialog>);
  const cell = screen.getByText(name);
  if (trigger === 'focus') act(() => cell.focus());
  else fireEvent.mouseEnter(cell);
  expect(screen.getByRole('tooltip')).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledOnce();
});
