/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import DiagramCanvas, { type DiagramCanvasProps } from './DiagramCanvas';
import { DIAGRAMS } from '@/lib/vehicleCondition/diagrams';
import { exteriorSheet, viewToSheet } from '@/lib/vehicleCondition/diagrams/sheet';
import type { DiagramView } from '@/lib/vehicleCondition/types';
import { installPointerEvent, mark, stubSvgBox, uuid } from './conditionTestUtils';

// The on-screen box is the sheet at one px per sheet unit, so a client point is a sheet point.
const SHEET = exteriorSheet(DIAGRAMS.CAR);
/** Client point of a view's own 0–1 point. */
const at = (view: DiagramView, x: number, y: number) => {
  const p = viewToSheet(SHEET, { view, x, y })!;
  return { clientX: p.x * SHEET.w, clientY: p.y * SHEET.h };
};

beforeAll(() => {
  installPointerEvent();
  stubSvgBox(SHEET.w, SHEET.h);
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
const tap = (el: Element, point: { clientX: number; clientY: number }) => {
  fireEvent.pointerDown(el, { pointerId: 1, ...point });
  fireEvent.pointerUp(el, { pointerId: 1, ...point });
};

describe('DiagramCanvas', () => {
  it('adds a mark on the view that was tapped, at that view’s own point, and announces its zone', () => {
    const { props, svg } = setup();
    tap(svg, at('LEFT', 0.45, 0.62));
    expect(props.onAddAt).toHaveBeenLastCalledWith('LEFT', 0.45, 0.62);
    expect(screen.getByRole('status')).toHaveTextContent('Mark 6 added on Front door (L)');
    tap(svg, at('REAR', 0.3, 0.4));
    expect(props.onAddAt).toHaveBeenLastCalledWith('REAR', 0.3, 0.4);
    tap(svg, at('RIGHT', 0.8, 0.25));
    expect(props.onAddAt).toHaveBeenLastCalledWith('RIGHT', 0.8, 0.25);
  });

  it('a tap in the empty corner of the sheet adds nothing', () => {
    const { props, svg } = setup();
    tap(svg, { clientX: 4, clientY: 4 });
    expect(props.onAddAt).not.toHaveBeenCalled();
  });

  it('a sideways drag is neither a tap nor a change of drawing', () => {
    const { props, svg } = setup();
    fireEvent.pointerDown(svg, { pointerId: 1, clientX: 300, clientY: 400 });
    fireEvent.pointerMove(svg, { pointerId: 1, clientX: 200, clientY: 404 });
    fireEvent.pointerUp(svg, { pointerId: 1, clientX: 200, clientY: 404 });
    expect(props.onAddAt).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: /Exterior/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('draws every exterior view and its pins at once, coloured by state', () => {
    setup();
    expect([...document.querySelectorAll('svg[role="img"] [data-view]')].map((g) => g.getAttribute('data-view')))
      .toEqual(['FRONT', 'LEFT', 'TOP', 'RIGHT', 'REAR']);
    expect(pin(1)).toHaveAttribute('data-tone', 'existing');
    expect(pin(2)).toHaveAttribute('data-tone', 'major');
    expect(pin(3)).toHaveAttribute('data-tone', 'minor');
    expect(pin(4)).toHaveAttribute('data-tone', 'resolved');
    expect(pin(2).firstElementChild?.className).toContain('bg-[var(--color-danger)]');
    expect(pin(3).firstElementChild?.className).toContain('bg-[var(--status-warning-bg)]');
    expect(pin(4).firstElementChild?.className).toContain('border-dashed');
    // The front view's pin is on the same sheet as the left view's.
    expect(pin(5)).not.toBeNull();
  });

  it('a small wobble selects; a drag past the threshold moves the pin within its own view', () => {
    const { props } = setup();
    const from = at('LEFT', 0.7, 0.62);
    fireEvent.pointerDown(pin(3), { pointerId: 2, ...from });
    fireEvent.pointerMove(pin(3), { pointerId: 2, clientX: from.clientX + 3, clientY: from.clientY + 1 });
    fireEvent.pointerUp(pin(3), { pointerId: 2, clientX: from.clientX + 3, clientY: from.clientY + 1 });
    fireEvent.click(pin(3));
    expect(props.onMove).not.toHaveBeenCalled();
    expect(props.onSelect).toHaveBeenCalledWith(uuid(3));

    const to = at('LEFT', 0.8, 0.62);
    fireEvent.pointerDown(pin(3), { pointerId: 3, ...from });
    fireEvent.pointerMove(pin(3), { pointerId: 3, ...to });
    fireEvent.pointerUp(pin(3), { pointerId: 3, ...to });
    fireEvent.click(pin(3));
    expect(props.onMove).toHaveBeenCalledWith(uuid(3), 0.8, 0.62);
    expect(props.onSelect).toHaveBeenCalledTimes(1);
  });

  it('a pin dragged onto another view stops at the edge of its own', () => {
    const { props } = setup();
    const from = at('LEFT', 0.7, 0.62);
    const to = at('TOP', 0.5, 0.5);
    fireEvent.pointerDown(pin(3), { pointerId: 3, ...from });
    fireEvent.pointerMove(pin(3), { pointerId: 3, ...to });
    fireEvent.pointerUp(pin(3), { pointerId: 3, ...to });
    const [, x, y] = (props.onMove as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThanOrEqual(1);
    // The left flank stands with its roof toward the plan: dragged past it, the pin rests on the roof edge.
    expect(y).toBe(0);
  });

  it('does not drag a baseline pin', () => {
    const { props } = setup();
    const from = at('LEFT', 0.2, 0.62);
    const to = at('LEFT', 0.4, 0.62);
    fireEvent.pointerDown(pin(1), { pointerId: 4, ...from });
    fireEvent.pointerMove(pin(1), { pointerId: 4, ...to });
    fireEvent.pointerUp(pin(1), { pointerId: 4, ...to });
    expect(props.onMove).not.toHaveBeenCalled();
  });

  it('arrow keys nudge a focused pin the way the arrow points on the sheet, and announce it', () => {
    const { props } = setup();
    const moved = () => {
      const [, x, y] = (props.onMove as ReturnType<typeof vi.fn>).mock.calls.at(-1)!;
      return viewToSheet(SHEET, { view: 'LEFT', x, y })!;
    };
    const start = viewToSheet(SHEET, { view: 'LEFT', x: 0.7, y: 0.62 })!;
    fireEvent.keyDown(pin(3), { key: 'ArrowRight' });
    expect(moved().x).toBeGreaterThan(start.x);
    expect(moved().y).toBeCloseTo(start.y, 3);
    fireEvent.keyDown(pin(3), { key: 'ArrowUp' });
    expect(moved().y).toBeLessThan(start.y);
    expect(screen.getByRole('status')).toHaveTextContent('Mark 3 moved');
  });

  it('"Add mark" is the no-tap way to place a pin (middle of the window)', () => {
    const { props } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Add mark on Top view' }));
    expect(props.onAddAt).toHaveBeenCalledWith('TOP', 0.5, 0.5);
  });

  it('Enter on the focused board adds a mark at the centre', () => {
    const { props } = setup();
    fireEvent.keyDown(screen.getByRole('group', { name: 'Exterior drawing' }), { key: 'Enter' });
    expect(props.onAddAt).toHaveBeenCalledWith('TOP', 0.5, 0.5);
  });

  it('the cabin is its own drawing: counted on its tab, opened from the tab or the list', () => {
    const { props } = setup({ marks: [mark(1), mark(2, { view: 'FRONT' }), mark(3, { view: 'INTERIOR', x: 0.5, y: 0.5 })] });
    expect(screen.getByRole('tab', { name: 'Exterior · 2' })).toHaveAttribute('aria-selected', 'true');
    expect(pin(3)).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Interior · 1' }));
    expect(pin(3)).not.toBeNull();
    expect(pin(1)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^1 · / }));
    expect(screen.getByRole('tab', { name: 'Exterior · 2' })).toHaveAttribute('aria-selected', 'true');
    expect(props.onSelect).toHaveBeenCalledWith(uuid(1));
  });

  it('lists every mark as "n · zone · type · severity" with the needs-photo cue', () => {
    setup({ needsPhotoIds: new Set([uuid(2)]) });
    expect(screen.getByRole('button', { name: '2 · Front door (L) · Dent · Major · Needs a photo · Left view' })).toBeInTheDocument();
    expect(screen.getByText('Needs photo')).toBeInTheDocument();
  });

  it('readOnly: no adding, no dragging, disabled controls', () => {
    const { props, svg } = setup({ readOnly: true });
    tap(svg, at('LEFT', 0.45, 0.62));
    expect(props.onAddAt).not.toHaveBeenCalled();
    expect(pin(3)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Add mark on/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^3 · / })).toBeDisabled();
  });

  it('zoom buttons close in on the sheet and Reset zoom shows all of it again', () => {
    setup();
    const svg = document.querySelector('svg[role="img"]') as SVGSVGElement;
    const whole = `0 0 ${SHEET.w} ${SHEET.h}`;
    expect(svg.getAttribute('viewBox')).toBe(whole);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    const [, , w, h] = (svg.getAttribute('viewBox') ?? '').split(' ').map(Number);
    expect(w).toBeCloseTo(SHEET.w / 1.5, 6);
    expect(h).toBeCloseTo(SHEET.h / 1.5, 6);
    fireEvent.click(screen.getByRole('button', { name: /Reset zoom/ }));
    expect(svg.getAttribute('viewBox')).toBe(whole);
  });
});
