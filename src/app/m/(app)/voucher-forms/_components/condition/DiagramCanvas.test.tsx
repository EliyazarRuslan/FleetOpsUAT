/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import DiagramCanvas, { type DiagramCanvasProps } from './DiagramCanvas';
import { installPointerEvent, mark, stubSvgBox, uuid } from './conditionTestUtils';

beforeAll(() => {
  installPointerEvent();
  stubSvgBox(400, 200);
});
afterEach(cleanup);

function setup(over: Partial<DiagramCanvasProps> = {}) {
  const props: DiagramCanvasProps = {
    diagramType: 'CAR',
    marks: [
      mark(1, { status: 'PRE_EXISTING', fromBaseline: true, x: 0.2 }),
      mark(2, { severity: 'MAJOR', x: 0.5 }),
      mark(3, { x: 0.7 }),
      mark(4, { status: 'RESOLVED', fromBaseline: true, x: 0.9 }),
      mark(5, { view: 'FRONT', x: 0.5, y: 0.6 }),
    ],
    selectedId: null,
    onAddAt: vi.fn(),
    onSelect: vi.fn(),
    onMove: vi.fn(),
    ...over,
  };
  render(<DiagramCanvas {...props} />);
  const svg = document.querySelector('svg[role="img"]') as SVGSVGElement;
  return { props, svg };
}

const pin = (n: number) => document.querySelector(`[data-pin="${uuid(n)}"]`) as HTMLButtonElement;
const tap = (el: Element, x: number, y: number) => {
  fireEvent.pointerDown(el, { pointerId: 1, clientX: x, clientY: y });
  fireEvent.pointerUp(el, { pointerId: 1, clientX: x, clientY: y });
};

describe('DiagramCanvas', () => {
  it('adds a mark at the normalised tap point and announces its zone', () => {
    const { props, svg } = setup();
    tap(svg, 180, 124);
    expect(props.onAddAt).toHaveBeenCalledWith('LEFT', 0.45, 0.62);
    expect(screen.getByRole('status')).toHaveTextContent('Mark 6 added on Front door (L)');
  });

  it('treats a long horizontal swipe as a view change, not a tap', () => {
    const { props, svg } = setup();
    fireEvent.pointerDown(svg, { pointerId: 1, clientX: 300, clientY: 100 });
    fireEvent.pointerMove(svg, { pointerId: 1, clientX: 200, clientY: 104 });
    fireEvent.pointerUp(svg, { pointerId: 1, clientX: 200, clientY: 104 });
    expect(props.onAddAt).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: /Right/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('colours pins by state', () => {
    setup();
    expect(pin(1)).toHaveAttribute('data-tone', 'existing');
    expect(pin(2)).toHaveAttribute('data-tone', 'major');
    expect(pin(3)).toHaveAttribute('data-tone', 'minor');
    expect(pin(4)).toHaveAttribute('data-tone', 'resolved');
    expect(pin(2).firstElementChild?.className).toContain('bg-[var(--color-danger)]');
    expect(pin(3).firstElementChild?.className).toContain('bg-[var(--status-warning-bg)]');
    expect(pin(4).firstElementChild?.className).toContain('border-dashed');
    // Only the current view's pins are drawn.
    expect(pin(5)).toBeNull();
  });

  it('a small wobble selects; a drag past the threshold moves', () => {
    const { props } = setup();
    fireEvent.pointerDown(pin(3), { pointerId: 2, clientX: 280, clientY: 124 });
    fireEvent.pointerMove(pin(3), { pointerId: 2, clientX: 283, clientY: 125 });
    fireEvent.pointerUp(pin(3), { pointerId: 2, clientX: 283, clientY: 125 });
    fireEvent.click(pin(3));
    expect(props.onMove).not.toHaveBeenCalled();
    expect(props.onSelect).toHaveBeenCalledWith(uuid(3));

    fireEvent.pointerDown(pin(3), { pointerId: 3, clientX: 280, clientY: 124 });
    fireEvent.pointerMove(pin(3), { pointerId: 3, clientX: 320, clientY: 124 });
    fireEvent.pointerUp(pin(3), { pointerId: 3, clientX: 320, clientY: 124 });
    fireEvent.click(pin(3));
    expect(props.onMove).toHaveBeenCalledWith(uuid(3), 0.8, 0.62);
    expect(props.onSelect).toHaveBeenCalledTimes(1);
  });

  it('does not drag a baseline pin', () => {
    const { props } = setup();
    fireEvent.pointerDown(pin(1), { pointerId: 4, clientX: 80, clientY: 124 });
    fireEvent.pointerMove(pin(1), { pointerId: 4, clientX: 160, clientY: 124 });
    fireEvent.pointerUp(pin(1), { pointerId: 4, clientX: 160, clientY: 124 });
    expect(props.onMove).not.toHaveBeenCalled();
  });

  it('nudges a focused pin 1% per arrow key and announces it', () => {
    const { props } = setup();
    fireEvent.keyDown(pin(3), { key: 'ArrowRight' });
    expect(props.onMove).toHaveBeenCalledWith(uuid(3), 0.71, 0.62);
    fireEvent.keyDown(pin(3), { key: 'ArrowUp' });
    expect(props.onMove).toHaveBeenLastCalledWith(uuid(3), 0.7, 0.61);
    expect(screen.getByRole('status')).toHaveTextContent('Mark 3 moved');
  });

  it('"Add mark" is the no-tap way to place a pin (view centre)', () => {
    const { props } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Add mark on Left view' }));
    expect(props.onAddAt).toHaveBeenCalledWith('LEFT', 0.5, 0.5);
  });

  it('Enter on the focused board adds a mark at the centre', () => {
    const { props } = setup();
    fireEvent.keyDown(screen.getByRole('tabpanel'), { key: 'Enter' });
    expect(props.onAddAt).toHaveBeenCalledWith('LEFT', 0.5, 0.5);
  });

  it('shows per-view counts and switches view from the tabs and the list', () => {
    const { props } = setup();
    expect(within(screen.getByRole('tab', { name: /Left/ })).getByText('4')).toBeInTheDocument();
    expect(within(screen.getByRole('tab', { name: /Front/ })).getByText('1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Front/ }));
    expect(pin(5)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^3 · / }));
    expect(screen.getByRole('tab', { name: /Left/ })).toHaveAttribute('aria-selected', 'true');
    expect(props.onSelect).toHaveBeenCalledWith(uuid(3));
  });

  it('lists every mark as "n · zone · type · severity" with the needs-photo cue', () => {
    setup({ needsPhotoIds: new Set([uuid(2)]) });
    expect(screen.getByRole('button', { name: '2 · Front door (L) · Dent · Major · Needs a photo · Left view' })).toBeInTheDocument();
    expect(screen.getByText('Needs photo')).toBeInTheDocument();
  });

  it('readOnly: no adding, no dragging, disabled controls', () => {
    const { props, svg } = setup({ readOnly: true });
    tap(svg, 180, 124);
    expect(props.onAddAt).not.toHaveBeenCalled();
    expect(pin(3)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Add mark on/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^3 · / })).toBeDisabled();
  });

  it('zoom buttons and Reset zoom', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    const svg = document.querySelector('svg[role="img"]') as SVGSVGElement;
    expect(svg.getAttribute('viewBox')).toBe('66.66666666666666 33.33333333333333 266.6666666666667 133.33333333333334');
    fireEvent.click(screen.getByRole('button', { name: /Reset zoom/ }));
    expect(svg.getAttribute('viewBox')).toBe('0 0 400 200');
  });
});
