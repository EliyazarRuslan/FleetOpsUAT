// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import JobDraftCard from './JobDraftCard';
import { draftRow } from './fixtures';

vi.mock('@/app/(dashboard)/command-center/_components/CreateJobModal', () => ({
  default: ({ initialForm, onCreated }: { initialForm?: Record<string, string>; onCreated: (r: unknown, saved?: unknown) => void }) => (
    <div role="dialog" aria-label={`Add job ${initialForm?.vehicleNumber ?? ''}`}>
      <button type="button" onClick={() => onCreated({ id: 'j9', effectiveSlot: '1330', movedToWaitlist: false, preOpenWarning: null })}>
        Save from form
      </button>
      <button
        type="button"
        onClick={() => onCreated({ id: 'j9', effectiveSlot: '1330', movedToWaitlist: false, preOpenWarning: null }, { vehicleNumber: 'SKP9999Z', date: '2026-12-11' })}
      >
        Save changed plate
      </button>
    </div>
  ),
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const rows = [
  draftRow({ key: 'a', vehicleNumber: 'SNR995T', jobTime: '09:00', earlyJob: true }),
  draftRow({ key: 'b', vehicleNumber: 'GBN3713J', timeSlot: 'WAITLIST', status: 'warn', notes: ['GBN3713J already has an open job on 2026-12-09'] }),
  draftRow({ key: 'c', vehicleNumber: 'SKP5566Z', status: 'needs', replacementDecision: '', missing: ['Replacement vehicle'] }),
  draftRow({ key: 'd', vehicleNumber: 'ZZZ1Z', status: 'blocked', notes: ['ZZZ1Z is not in the fleet master — check the plate'] }),
];

function renderCard(state = {}) {
  const onRowState = vi.fn();
  const onSummary = vi.fn();
  render(<JobDraftCard drafts={{ rows }} state={state} onRowState={onRowState} onSummary={onSummary} />);
  return { onRowState, onSummary };
}

const rowOf = (plate: string) => screen.getByText(plate).closest('li') as HTMLElement;

describe('JobDraftCard', () => {
  it('lists every draft row with its status and reasons', () => {
    renderCard();
    expect(screen.getByRole('region', { name: /4 jobs to review/i })).toBeTruthy();
    expect(within(rowOf('SKP5566Z')).getByText(/Replacement vehicle/)).toBeTruthy();
    expect(within(rowOf('ZZZ1Z')).getByText(/not in the fleet master/)).toBeTruthy();
    expect(within(rowOf('GBN3713J')).getByText(/already has an open job/)).toBeTruthy();
  });

  it('only rows that can be created are tickable, ticked by default', () => {
    renderCard();
    const box = (plate: string) => screen.getByRole('checkbox', { name: `Create ${plate}` }) as HTMLInputElement;
    expect(box('SNR995T').checked).toBe(true);
    expect(box('GBN3713J').checked).toBe(true);
    expect(box('SKP5566Z').disabled).toBe(true);
    expect(box('ZZZ1Z').disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Create 2 jobs' })).toBeTruthy();
    fireEvent.click(box('GBN3713J'));
    expect(screen.getByRole('button', { name: 'Create 1 job' })).toBeTruthy();
  });

  it('shows the Early Job tag only on an early Job Time', () => {
    renderCard();
    expect(within(rowOf('SNR995T')).getByText('Early Job SGD 25.00')).toBeTruthy();
    expect(within(rowOf('GBN3713J')).queryByText('Early Job SGD 25.00')).toBeNull();
  });

  it('a created row shows where it landed, is not tickable and has no Edit', () => {
    renderCard({ a: { phase: 'created', lane: 'WAITLIST', movedToWaitlist: true } });
    const row = rowOf('SNR995T');
    expect(within(row).getByText(/Created · Wait List/)).toBeTruthy();
    expect(within(row).getByText(/moved — slot full or past cut-off/)).toBeTruthy();
    expect(within(row).queryByRole('checkbox')).toBeNull();
    expect(within(row).queryByRole('button', { name: /Edit/ })).toBeNull();
  });

  it('Edit opens the Add job form with the row and marks it created on save', async () => {
    const { onRowState, onSummary } = renderCard();
    fireEvent.click(within(rowOf('SKP5566Z')).getByRole('button', { name: 'Edit SKP5566Z' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save from form' }));
    expect(onRowState).toHaveBeenCalledWith('c', { phase: 'created', lane: '1330', movedToWaitlist: false });
    expect(onSummary).toHaveBeenCalledWith('Created 1 job: SKP5566Z 13:30.');
  });
});

describe('JobDraftCard shows everything it will save', () => {
  it('shows each row\'s date and every non-empty detail', () => {
    const row = draftRow({
      key: 'x', vehicleNumber: 'SNR995T', date: '2026-12-10', username: 'Tan Ah Kow', userEmail: 'tan@example.com',
      remarks: 'call before arriving', replacementVehicleModel: 'Corolla', rplVehLocation: 'HQ level 2',
      company: 'ACME PTE LTD', vehicleModel: 'Toyota Corolla', jobPic: 'Mary Tan',
    });
    render(<JobDraftCard drafts={{ rows: [row] }} state={{}} onRowState={vi.fn()} onSummary={vi.fn()} />);
    const li = rowOf('SNR995T');
    for (const text of ['10 Dec 2026', 'Tan Ah Kow', 'tan@example.com', 'call before arriving', 'Corolla', 'HQ level 2', 'ACME PTE LTD', 'Toyota Corolla', 'Mary Tan']) {
      expect(within(li).getByText(new RegExp(text)), text).toBeTruthy();
    }
  });
});

describe('JobDraftCard after Edit changed the plate or date', () => {
  it('records and shows what was actually saved', async () => {
    const { onRowState, onSummary } = renderCard();
    fireEvent.click(within(rowOf('SKP5566Z')).getByRole('button', { name: 'Edit SKP5566Z' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save changed plate' }));
    expect(onRowState).toHaveBeenCalledWith('c', { phase: 'created', lane: '1330', movedToWaitlist: false, vehicleNumber: 'SKP9999Z', date: '2026-12-11' });
    expect(onSummary).toHaveBeenCalledWith('Created 1 job: SKP9999Z 13:30.');
  });

  it('a created row saved under another plate says so', () => {
    renderCard({ c: { phase: 'created', lane: '1330', movedToWaitlist: false, vehicleNumber: 'SKP9999Z', date: '2026-12-11' } });
    expect(within(rowOf('SKP5566Z')).getByText(/Saved as SKP9999Z on 11 Dec 2026/)).toBeTruthy();
  });

  it('shows a repeated reason only once', () => {
    const row = draftRow({ key: 'z', vehicleNumber: 'DUP1A', status: 'warn', notes: ['Slot full or past cut-off — may go to Wait List', 'Slot full or past cut-off — may go to Wait List'] });
    render(<JobDraftCard drafts={{ rows: [row] }} state={{}} onRowState={vi.fn()} onSummary={vi.fn()} />);
    expect(within(rowOf('DUP1A')).getAllByText(/Slot full or past cut-off/)).toHaveLength(1);
  });
});
