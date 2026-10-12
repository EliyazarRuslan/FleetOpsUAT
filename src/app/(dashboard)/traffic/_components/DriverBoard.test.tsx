// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import DriverBoard from './DriverBoard';

afterEach(cleanup);

it('offers "Create jobs" as a link to the Command Center when nothing is scheduled', () => {
  const traffic = { date: '2026-10-12', dateLabel: '', drivers: [], unassigned: [], summary: { totalJobs: 0, totalDrivers: 0, unassignedCount: 0, completedCount: 0 } };
  render(<DriverBoard traffic={traffic} isPending={false} isError={false} error={null} onRetry={vi.fn()} onStatusChange={vi.fn()} />);
  const link = screen.getByRole('link', { name: /Create jobs/ });
  expect(link.getAttribute('href')).toBe('/command-center');
});
