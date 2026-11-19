// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import DateRangePicker, { type DateRange } from './DateRangePicker';

function Harness({ initial = { from: '', to: '' } }: { initial?: DateRange }) {
  const [value, setValue] = useState(initial);
  return <><DateRangePicker id="t" value={value} onChange={setValue} /><output data-testid="v">{`${value.from}|${value.to}`}</output></>;
}
afterEach(cleanup);

describe('DateRangePicker', () => {
  it('pops out a calendar; two clicks set the range in date order and close it', () => {
    render(<Harness initial={{ from: '2026-09-10', to: '2026-09-12' }} />);
    fireEvent.click(screen.getByRole('button', { name: /^Time range/ }));
    expect(screen.getByRole('dialog', { name: 'Choose a time range' })).toBeTruthy();
    expect(screen.getByText('September 2026')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '20 Sep 2026' }));
    fireEvent.click(screen.getByRole('button', { name: '5 Sep 2026' }));
    expect(screen.getByTestId('v').textContent).toBe('2026-09-05|2026-09-20');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: /5 Sep 2026 – 20 Sep 2026/ })).toBeTruthy();
  });

  it('moves between months and clears back to Any date', () => {
    render(<Harness initial={{ from: '2026-12-30', to: '2027-01-02' }} />);
    fireEvent.click(screen.getByRole('button', { name: /^Time range/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByText('January 2027')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Clear time range' }));
    expect(screen.getByTestId('v').textContent).toBe('|');
    expect(screen.getByRole('button', { name: /Any date/ })).toBeTruthy();
  });
});
