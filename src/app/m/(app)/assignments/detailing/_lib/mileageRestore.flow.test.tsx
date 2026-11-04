// @vitest-environment jsdom
/**
 * The page's wiring for a mileage-refused queued Submit, with the real hooks
 * and the real Vehicle section + notices: open the job → banner, queued
 * values restored, Current Mileage editable and highlighted → a corrected
 * value clears the flag and passes the floor check.
 */
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';

const m = vi.hoisted(() => ({ items: [] as QueuedItem[] }));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ useOfflineQueue: () => ({ items: m.items }) }));

import FormNotices from '../_components/FormNotices';
import VehicleSection from '../_components/VehicleSection';
import { EMPTY_FORM } from './formDefaults';
import { useMileageRejection } from './useMileageRejection';
import { useStartMileage } from './useStartMileage';

afterEach(cleanup);

let lastCheck: { ok: boolean; km: number | null } | null = null;

function Harness({ ready }: { ready: boolean }) {
  const [form, setForm] = useState({ ...EMPTY_FORM, vehicleNumber: 'SNN8731G', remarks: '' });
  const mileage = useStartMileage();
  const refusal = useMileageRejection({
    clientReportId: 'crid-1',
    ready,
    onRestore: (patch) => setForm((prev) => ({ ...prev, ...patch })),
    flagField: mileage.flagRejected,
  });
  return (
    <>
      <FormNotices prefillError="" scopeSubmitted={false} reviewMode={false} mileageNotice={refusal.notice} />
      <p data-testid="remarks">{form.remarks}</p>
      <VehicleSection form={form} set={vi.fn()} fieldErrors={{}} hideReplacement rentalLabels={false} locked={false}
        mileage={{ ...mileage.info(false, true), required: false, onEnter: vi.fn(), editable: mileage.editable() }} />
      <button type="button" onClick={() => { lastCheck = mileage.checkTyped(); }}>check</button>
    </>
  );
}

describe('opening a job whose queued Submit was refused for mileage', () => {
  it('shows the notice, restores the queued values, and leaves the field editable and highlighted until corrected', () => {
    m.items = [{
      id: 'crid-1',
      url: '/api/mobile/detailing-reports',
      method: 'POST',
      body: { remarks: 'left at gate', currentMileage: 1200 },
      kind: 'detailing-report',
      createdAt: 1,
      failed: true,
      lastStatus: 400,
      needsAttention: { code: 'MILEAGE_BELOW_SERVICE', currentKm: 1200, floorKm: 45000 },
    }];
    const view = render(<Harness ready={false} />);
    view.rerender(<Harness ready />);

    expect(screen.getByText('Current Mileage not accepted').closest('[role="status"]')).toHaveTextContent(
      'Current mileage 1,200 km is below the last service reading (45,000 km). Correct it and resubmit.',
    );
    expect(screen.getByTestId('remarks')).toHaveTextContent('left at gate');
    const field = screen.getByLabelText('Current Mileage') as HTMLInputElement;
    expect(field.readOnly).toBe(false);
    expect(field.value).toBe('1200');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Cannot be less than the last servicing mileage (45,000 km).')).toBeInTheDocument();

    fireEvent.change(field, { target: { value: '46000' } });
    expect(field).not.toHaveAttribute('aria-invalid');
    act(() => screen.getByText('check').click());
    expect(lastCheck).toEqual({ ok: true, km: 46000 });
  });
});
