// Test-only helpers for the condition canvas suites (jsdom has no PointerEvent
// and no layout).
import type { MarkView } from './markModel';

export function installPointerEvent(): void {
  if (typeof window === 'undefined' || 'PointerEvent' in window) return;
  class TestPointerEvent extends MouseEvent {
    pointerId: number;
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? 'touch';
    }
  }
  Object.defineProperty(window, 'PointerEvent', { value: TestPointerEvent, configurable: true });
}

/** Give every diagram SVG a fixed on-screen box (jsdom lays nothing out). */
export function stubSvgBox(width = 400, height = 200): void {
  const rect = { left: 0, top: 0, x: 0, y: 0, width, height, right: width, bottom: height, toJSON: () => ({}) };
  SVGElement.prototype.getBoundingClientRect = () => rect as DOMRect;
}

export const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export function mark(n: number, over: Partial<MarkView> = {}): MarkView {
  return {
    id: uuid(n),
    view: 'LEFT',
    x: 0.45,
    y: 0.62,
    damageType: 'DENT',
    severity: 'MINOR',
    note: '',
    status: 'NEW',
    ...over,
  };
}
