// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import SegmentedControl from './SegmentedControl';

afterEach(cleanup);

it('marks the tray and each segment for pill styling', () => {
  const options = [{ key: 'day', label: 'Day' }, { key: 'week', label: 'Week' }];
  render(<SegmentedControl options={options} value="day" onChange={() => {}} ariaLabel="Group by" />);
  expect(screen.getByRole('group').hasAttribute('data-pill')).toBe(true);
  for (const button of screen.getAllByRole('button')) expect(button.hasAttribute('data-pill')).toBe(true);
});
