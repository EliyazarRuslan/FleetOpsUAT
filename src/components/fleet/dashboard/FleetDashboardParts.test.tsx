// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { HealthStat, WorklistCard } from './FleetDashboardParts';
afterEach(cleanup);
it('does not style a zero alert count as danger', () => {
  render(<HealthStat label="Critical" value={0} accent="red" />);
  expect(screen.getByText('0').className).toContain('text-ink');
});
it('retains danger for a nonzero count', () => {
  render(<HealthStat label="Critical" value={2} accent="red" />);
  expect(screen.getByText('2').className).toContain('text-[var(--status-danger-fg)]');
});
it('uses a neutral header for an empty risk worklist', () => {
  render(<WorklistCard title="Critical" accent="red" total={0} rows={[]} href="/fleet" />);
  expect(screen.getByText('Critical').parentElement?.className).toContain('bg-neutral-50');
});
