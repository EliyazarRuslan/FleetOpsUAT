/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: m.push }),
  usePathname: () => '/m/recoveries/job',
}));

import BreakdownFormBlock from './BreakdownFormBlock';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const VOUCHER = { id: 9, voucherNo: 'VF-000009', voucherType: 'service-breakdown', status: 'DRAFT' };
const base = { headingId: 'h', viewerOnly: false, starting: false, startError: '', conflict: null, start: vi.fn() };

describe('BreakdownFormBlock', () => {
  it('names the form and opens it from the recovery job, saving the job first', async () => {
    const onBeforeLeave = vi.fn(async () => true);
    render(<BreakdownFormBlock {...base} voucher={VOUCHER} onBeforeLeave={onBeforeLeave} />);
    expect(screen.getByRole('heading', { name: 'Service Breakdown Form' })).toBeTruthy();
    expect(screen.getByText('VF-000009')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open voucher' }));
    await waitFor(() => expect(m.push).toHaveBeenCalledWith('/m/voucher-forms/detail?id=9&from=recovery'));
    expect(onBeforeLeave).toHaveBeenCalled();
  });

  it('starts the form when the job has none yet', () => {
    const start = vi.fn(async () => VOUCHER);
    render(<BreakdownFormBlock {...base} start={start} voucher={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start the form' }));
    expect(start).toHaveBeenCalledWith('service-breakdown');
  });

  it('explains the signed form stays the record — never a dead end', () => {
    render(<BreakdownFormBlock {...base} voucher={null} conflict="A signed Vehicle Exchange Form is already on this job." />);
    expect(screen.getByRole('status').textContent).toBe(
      'A signed Vehicle Exchange Form is already on this job. It stays as this job’s record — you can still submit.',
    );
    expect(screen.queryByRole('button', { name: 'Start the form' })).toBeNull();
  });

  it('only a viewer: no start button', () => {
    render(<BreakdownFormBlock {...base} viewerOnly voucher={null} />);
    expect(screen.queryByRole('button', { name: 'Start the form' })).toBeNull();
  });
});
