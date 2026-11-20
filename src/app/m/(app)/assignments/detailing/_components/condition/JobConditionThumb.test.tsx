/** @vitest-environment jsdom */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import JobConditionThumb from './JobConditionThumb';
import type { DrawnMark } from './jobConditionView';

afterEach(cleanup);

const mark = (id: string, over: Partial<DrawnMark> = {}): DrawnMark => ({ id, view: 'LEFT', x: 0.4, y: 0.6, status: 'NEW', severity: 'MINOR', ...over });
const dots = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-mark-dot]')];

describe('JobConditionThumb', () => {
  it('renders the five exterior views of the vehicle on one sheet', () => {
    const { container } = render(<JobConditionThumb diagramType="CAR" marks={[]} />);
    const views = [...container.querySelectorAll('g[data-view]')].map((g) => g.getAttribute('data-view'));
    expect(views.sort()).toEqual(['FRONT', 'LEFT', 'REAR', 'RIGHT', 'TOP']);
    expect(dots(container)).toHaveLength(0);
  });

  it('draws one dot per exterior mark, in the pin’s tone; interior marks are not drawn', () => {
    const { container } = render(
      <JobConditionThumb
        diagramType="SUV_MPV"
        marks={[
          mark('a'),
          mark('b', { view: 'TOP', severity: 'MAJOR' }),
          mark('c', { view: 'REAR', status: 'PRE_EXISTING' }),
          mark('d', { view: 'FRONT', status: 'RESOLVED' }),
          mark('e', { view: 'INTERIOR' }),
        ]}
      />,
    );
    expect(dots(container).map((d) => d.dataset.markDot)).toEqual(['minor', 'major', 'existing', 'resolved']);
  });

  it('draws nothing without a diagram type', () => {
    const { container } = render(<JobConditionThumb diagramType={null} marks={[mark('a')]} />);
    expect(container.innerHTML).toBe('');
  });

  it('is decoration: hidden from assistive tech (the chip carries the count) and not interactive', () => {
    const { container } = render(<JobConditionThumb diagramType="CAR" marks={[mark('a')]} />);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('button, a, [tabindex]')).toBeNull();
  });
});
