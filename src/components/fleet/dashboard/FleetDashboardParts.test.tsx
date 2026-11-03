// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { CceWorkload, WorklistCard } from './FleetDashboardParts';
afterEach(cleanup);
it('shows an all-clear line for an empty risk worklist', () => {
  render(<WorklistCard title="Critical" accent="red" total={0} rows={[]} href="/fleet" />);
  expect(screen.getByText('All clear')).toBeTruthy();
});
it('shows a non-zero worklist total as a badge', () => {
  render(<WorklistCard title="Critical" accent="red" total={2} rows={[{ plate: 'SNT1A', sub: 'Hiace', trail: '3d', trailTone: 'warning' }]} href="/fleet" />);
  expect(screen.getByText('2')).toBeTruthy();
  expect(screen.getByText('View all 2 →')).toBeTruthy();
});
it('labels a #N/A CCE as Unassigned', () => {
  render(<CceWorkload rows={[{ cce: '#N/A', vehicles: 4, svcOverdue: 0, svcCritical: 0 }]} />);
  expect(screen.getByText('Unassigned')).toBeTruthy();
  expect(screen.queryByText('#N/A')).toBeNull();
});
