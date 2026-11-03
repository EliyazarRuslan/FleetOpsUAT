// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import LineChart from './LineChart';
import AreaTrend from './AreaTrend';
import ColumnChart from './ColumnChart';

afterEach(cleanup);

describe('chart theme applied', () => {
  it('LineChart shows the empty state when every point is null or zero', () => {
    render(<LineChart points={[{ date: '2026-10-01', count: null }, { date: '2026-10-02', count: 0 }]} />);
    expect(screen.getByText('No data')).toBeTruthy();
  });

  it('LineChart breaks the line at a null point and ticks in whole numbers', () => {
    const { container } = render(<LineChart points={[{ date: '2026-10-01', count: 1 }, { date: '2026-10-02', count: null }, { date: '2026-10-03', count: 2 }]} />);
    const line = container.querySelector('path[fill="none"]');
    expect(line?.getAttribute('d')?.match(/M/g)).toHaveLength(2);
    const ticks = [...container.querySelectorAll('text[text-anchor="end"]')].map((t) => t.textContent);
    expect(ticks).toEqual(expect.arrayContaining(['0', '1', '2']));
    expect(ticks.some((t) => /\d\.\d/.test(t ?? ''))).toBe(false);
  });

  it('AreaTrend tooltip lists every series and the total; legend top of stack first', () => {
    const keys = [{ key: 'a', label: 'Alpha', color: 'red' }, { key: 'b', label: 'Beta', color: 'blue' }];
    const { container } = render(
      <AreaTrend period="day" keys={keys} series={[{ date: '2026-10-01', values: { a: 1, b: 2 } }, { date: '2026-10-02', values: { a: 3 } }]} />,
    );
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Beta', 'Alpha']);
    const hits = container.querySelectorAll('rect[fill="transparent"]');
    fireEvent.mouseEnter(hits[1]);
    expect(screen.getByText('Total')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('ColumnChart shows the empty state for all-zero data', () => {
    render(<ColumnChart data={[{ label: 'x', values: { a: 0 } }]} series={[{ key: 'a', label: 'A', color: 'red' }]} />);
    expect(screen.getByText('No data')).toBeTruthy();
  });
});
