// @vitest-environment jsdom
import React from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import PoolMobileCards from './PoolMobileCards';
import type { ReplacementVehicle, PoolRowContext } from './poolTypes';
vi.mock('./ExpandedDetail', () => ({default: () => null}));
it('shows the ready-to-return date without expanding a phone card', () => {
  const v = {id:'1',vehicle:'TEST1',status:'Replacement',dateReadyToReturn:'2026-09-15T00:00:00+08:00'} as ReplacementVehicle;
  const row = {expandedId:null,assignVehicle:null,onToggleExpanded:vi.fn()} as unknown as PoolRowContext;
  render(<PoolMobileCards pageVehicles={[v]} row={row} />);
  expect(screen.getByText(/Ready to return:/)).toBeTruthy();
  expect(screen.getByRole('button').getAttribute('aria-haspopup')).toBe('dialog');
});
