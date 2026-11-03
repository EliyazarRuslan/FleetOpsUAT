// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import ChartTooltip from './ChartTooltip';
import ChartLegend from './ChartLegend';

afterEach(cleanup);

const SERIES = [
  { key: 'detailing', label: 'Detailing', color: 'blue' },
  { key: 'recovery', label: 'Recovery', color: 'orange' },
];

describe('ChartTooltip', () => {
  it('adds the detail lines read from the hovered row', () => {
    render(
      <ChartTooltip
        series={SERIES}
        active
        label="9 Oct"
        details={(row) => [{ label: 'Created', value: String(row.created) }]}
        payload={[{ dataKey: 'detailing', value: 3, payload: { detailing: 3, created: 7 } }]}
      />,
    );
    expect(screen.getByText('Created').parentElement?.textContent).toBe('Created7');
  });

  it('renders nothing when inactive', () => {
    const { container } = render(<ChartTooltip series={SERIES} active={false} payload={[]} />);
    expect(container.textContent).toBe('');
  });

  it('lists every series in stack order and the total', () => {
    render(
      <ChartTooltip
        series={SERIES}
        stacked
        active
        label="9 Oct"
        payload={[{ dataKey: 'detailing', value: 3, payload: { detailing: 3 } }]}
      />,
    );
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items[0]).toContain('Recovery');
    expect(items[0]).toContain('—');
    expect(items[1]).toContain('Detailing');
    expect(items[1]).toContain('3');
    expect(screen.getByText('Total').parentElement?.textContent).toContain('3');
    expect(screen.getByText('9 Oct')).toBeTruthy();
  });

  it('reads values from the row so series recharts skipped still show', () => {
    render(
      <ChartTooltip
        series={SERIES}
        active
        label="x"
        format={(v) => `${v} jobs`}
        payload={[{ dataKey: 'detailing', value: 1, payload: { detailing: 1, recovery: 4 } }]}
      />,
    );
    expect(screen.getByText('4 jobs')).toBeTruthy();
    expect(screen.getByText('5 jobs')).toBeTruthy();
  });

  it('can hide the total for series that do not add up', () => {
    render(<ChartTooltip series={SERIES} active showTotal={false} label="x" payload={[{ dataKey: 'detailing', value: 1, payload: { detailing: 1 } }]} />);
    expect(screen.queryByText('Total')).toBeNull();
  });
});

describe('ChartLegend', () => {
  it('lists stacked series top first', () => {
    render(<ChartLegend series={SERIES} stacked />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Recovery', 'Detailing']);
  });
});
