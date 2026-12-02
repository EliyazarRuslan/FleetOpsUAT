// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import NeedsYouStrip from './NeedsYouStrip';

afterEach(cleanup);

const slots = {
  BREAKDOWN: [{ id: 'sample', jobPic: null, replacementVehicle: null, jobScope: 'Breakdown', status: 'PENDING', vehicleNumber: 'TEST123', carriedCount: 1 }],
};

describe('Full-width planner attention filters', () => {
  it('keeps mobile alerts collapsed initially and describes overlapping categories as items', () => {
    render(<NeedsYouStrip slots={slots} />);
    const disclosure = screen.getByText('Needs attention · 3').closest('details');
    expect(disclosure).not.toBeNull();
    expect(disclosure!.open).toBe(false);
    expect(screen.getByRole('region', { name: '3 items need attention' })).toBeTruthy();
  });

  it('preserves category toggling and clear actions in the inline desktop filters', () => {
    const onFilter = vi.fn();
    const { rerender } = render(<NeedsYouStrip slots={slots} activeFilter="no-pic" onFilter={onFilter} />);
    const desktop = within(screen.getByRole('region', { name: '3 items need attention' }));
    fireEvent.click(desktop.getByRole('button', { name: /job without CCE/ }));
    expect(onFilter).toHaveBeenLastCalledWith(null);
    fireEvent.click(desktop.getByRole('button', { name: /replacement pending/ }));
    expect(onFilter).toHaveBeenLastCalledWith('no-replacement');
    fireEvent.click(desktop.getByRole('button', { name: 'Clear filter' }));
    expect(onFilter).toHaveBeenLastCalledWith(null);
    rerender(<NeedsYouStrip slots={{ BREAKDOWN: [{ ...slots.BREAKDOWN[0], status: 'COMPLETED' }] }} />);
    expect(screen.queryByRole('region', { name: '3 items need attention' })).toBeNull();
  });
});

describe('Back-To-Back chip', () => {
  const quiet = { BREAKDOWN: [{ ...slots.BREAKDOWN[0], jobPic: 'Mei', replacementVehicle: 'SKA1', carriedCount: 0 }] };

  it('counts open Back-To-Backs from the ledger even with nothing else to do, and toggles its filter', () => {
    const onFilter = vi.fn();
    render(<NeedsYouStrip slots={quiet} backToBackOpen={2} onFilter={onFilter} />);
    const desktop = within(screen.getByRole('region', { name: '2 items need attention' }));
    fireEvent.click(desktop.getByRole('button', { name: /2\s*Back-To-Backs open/ }));
    expect(onFilter).toHaveBeenLastCalledWith('back-to-back');
  });

  it('hides the chip with none open', () => {
    render(<NeedsYouStrip slots={quiet} backToBackOpen={0} />);
    expect(screen.queryByRole('region')).toBeNull();
  });
});
