// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import ResizableTh from './ResizableTh';
import type { ResolvedColumn } from '@/lib/tableViews/types';

const COLUMN: ResolvedColumn = {
  key: 'customer', label: 'Customer', defaultWidth: 200, index: 1, width: 200,
  minWidth: 100, maxWidth: 400, resizable: true, hideable: true, sortable: true,
};

function renderTh(column: ResolvedColumn = COLUMN) {
  const onResize = vi.fn();
  const onResetWidth = vi.fn();
  const onSort = vi.fn();
  const utils = render(
    <table className="fc-rt">
      <thead>
        <tr>
          <ResizableTh column={column} tableWidth={600} onResize={onResize} onResetWidth={onResetWidth} ariaSort="none">
            <button type="button" onClick={onSort}>Customer</button>
          </ResizableTh>
        </tr>
      </thead>
    </table>,
  );
  return { ...utils, onResize, onResetWidth, onSort, handle: screen.getByRole('separator', { name: 'Resize Customer column' }) };
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('ResizableTh keyboard', () => {
  it('is a focusable vertical separator with ARIA values', () => {
    const { handle } = renderTh();
    expect(handle.tabIndex).toBe(0);
    expect(handle.getAttribute('aria-orientation')).toBe('vertical');
    expect(handle.getAttribute('aria-valuenow')).toBe('200');
    expect(handle.getAttribute('aria-valuemin')).toBe('100');
    expect(handle.getAttribute('aria-valuemax')).toBe('400');
    expect(handle.getAttribute('aria-valuetext')).toBe('200 pixels');
    expect(handle.closest('th')?.className).toContain('fc-cw-1');
  });

  it('steps with arrows (Shift for large steps), Home/End to bounds, Enter to reset', () => {
    const { handle, onResize, onResetWidth, onSort } = renderTh();
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    fireEvent.keyDown(handle, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });
    fireEvent.keyDown(handle, { key: 'Home' });
    fireEvent.keyDown(handle, { key: 'End' });
    expect(onResize.mock.calls).toEqual([
      ['customer', 210], ['customer', 190], ['customer', 250], ['customer', 150], ['customer', 100], ['customer', 400],
    ]);
    fireEvent.keyDown(handle, { key: 'Enter' });
    expect(onResetWidth).toHaveBeenCalledWith('customer');
    expect(onSort).not.toHaveBeenCalled();
  });

  it('never exceeds its bounds and updates aria-valuenow from the committed width', () => {
    const { handle, onResize, rerender } = renderTh({ ...COLUMN, width: 395 });
    fireEvent.keyDown(handle, { key: 'ArrowRight', shiftKey: true });
    expect(onResize).toHaveBeenLastCalledWith('customer', 400);
    rerender(
      <table><thead><tr>
        <ResizableTh column={{ ...COLUMN, width: 400 }} tableWidth={600} onResize={onResize} onResetWidth={vi.fn()}>
          <span>Customer</span>
        </ResizableTh>
      </tr></thead></table>,
    );
    const h = screen.getByRole('separator');
    expect(h.getAttribute('aria-valuenow')).toBe('400');
    onResize.mockClear();
    fireEvent.keyDown(h, { key: 'ArrowRight' });
    expect(onResize).not.toHaveBeenCalled();
  });

  it('renders no handle for a non-resizable column', () => {
    render(<table><thead><tr>
      <ResizableTh column={{ ...COLUMN, resizable: false }} tableWidth={600} onResize={vi.fn()} onResetWidth={vi.fn()}><span>A</span></ResizableTh>
    </tr></thead></table>);
    expect(screen.queryByRole('separator')).toBeNull();
  });
});

describe('ResizableTh pointer', () => {
  function drag(handle: HTMLElement, dx: number, end: 'pointerup' | 'pointercancel' = 'pointerup') {
    fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 1 });
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 100 + dx })); });
    act(() => { window.dispatchEvent(new MouseEvent(end, { clientX: 100 + dx })); });
  }

  it('commits the clamped width once on release and previews via validated CSS variables', () => {
    const { handle, onResize, container } = renderTh();
    const table = container.querySelector('table')!;
    fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 1 });
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 150 })); });
    expect(table.style.getPropertyValue('--fc-cw-1')).toBe('250px');
    expect(table.style.getPropertyValue('--fc-rt-w')).toBe('650px');
    expect(document.documentElement.classList.contains('fc-is-resizing')).toBe(true);
    act(() => { window.dispatchEvent(new MouseEvent('pointerup', { clientX: 150 })); });
    expect(onResize.mock.calls).toEqual([['customer', 250]]);
    expect(document.documentElement.classList.contains('fc-is-resizing')).toBe(false);

    onResize.mockClear();
    drag(handle, 5000);
    expect(onResize).toHaveBeenLastCalledWith('customer', 400);
  });

  it('ignores moves under 2px, and pointercancel or Escape commit nothing and clear the preview', () => {
    const { handle, onResize, container } = renderTh();
    drag(handle, 1);
    drag(handle, 80, 'pointercancel');
    fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 1 });
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 180 })); });
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    act(() => { window.dispatchEvent(new MouseEvent('pointerup', { clientX: 180 })); });
    expect(onResize).not.toHaveBeenCalled();
    expect(container.querySelector('table')!.hasAttribute('style')).toBe(false);
  });

  it('swallows the click that follows a drag so it does not sort', () => {
    const { handle, onSort, onResize } = renderTh();
    drag(handle, 40);
    expect(onResize).toHaveBeenCalledWith('customer', 240);
    fireEvent.click(screen.getByRole('button', { name: 'Customer' }));
    expect(onSort).not.toHaveBeenCalled();
    // A later, real click still sorts.
    return new Promise<void>((resolve) => setTimeout(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Customer' }));
      expect(onSort).toHaveBeenCalledTimes(1);
      resolve();
    }, 5));
  });

  it('removes the preview once the committed width renders, leaving no style attribute', () => {
    const onResize = vi.fn();
    const ui = (width: number) => (
      <table><thead><tr>
        <ResizableTh column={{ ...COLUMN, width }} tableWidth={600} onResize={onResize} onResetWidth={vi.fn()}><span>Customer</span></ResizableTh>
      </tr></thead></table>
    );
    const { rerender, container } = render(ui(200));
    const handle = screen.getByRole('separator');
    fireEvent.pointerDown(handle, { button: 0, clientX: 100, pointerId: 1 });
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 130 })); });
    act(() => { window.dispatchEvent(new MouseEvent('pointerup', { clientX: 130 })); });
    expect(container.querySelector('table')!.hasAttribute('style')).toBe(true);
    rerender(ui(230));
    expect(container.querySelectorAll('[style]')).toHaveLength(0);
  });

  it('double-click resets and a click on the handle does not reach the header', () => {
    const { handle, onResetWidth, onSort } = renderTh();
    fireEvent.click(handle);
    fireEvent.doubleClick(handle);
    expect(onResetWidth).toHaveBeenCalledWith('customer');
    expect(onSort).not.toHaveBeenCalled();
  });
});
