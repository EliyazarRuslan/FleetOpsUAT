// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CreateJobModal from './CreateJobModal';

vi.mock('../_lib/useCurrentUserName', () => ({ useCurrentUserName: () => 'Test User' }));
vi.mock('../_lib/useJobTypes', () => ({ useJobTypes: () => [] }));
vi.mock('../_lib/useWorkshops', () => ({ useWorkshops: () => [] }));
vi.mock('../_lib/useCcrRoster', () => ({ useCcrRoster: () => [] }));
vi.mock('../_lib/useFleetAutofill', () => ({
  useFleetAutofill: () => ({ lookupState: 'idle', fleetInfo: null, lookupVehicle: vi.fn() }),
}));
vi.mock('@/components/ui/form/LookupCombobox', () => ({
  default: ({ id, label }: { id: string; label: string }) => <label htmlFor={id}>{label}<input id={id} /></label>,
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Add job form opened from an AI draft (Edit)', () => {
  it('starts from the draft values and reports the created job', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url === '/api/detailing'
        ? { ok: true, status: 201, json: async () => ({ success: true, data: { id: 'job-1', effectiveSlot: '1330', movedToWaitlist: false } }) }
        : { ok: true, status: 200, json: async () => ({}) },
    );
    vi.stubGlobal('fetch', fetchMock);
    const onCreated = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CreateJobModal
          date="2026-12-08"
          pics={[]}
          layout="flat"
          onClose={vi.fn()}
          onCreated={onCreated}
          initialForm={{ vehicleNumber: 'SNR995T', date: '2026-12-09', timeSlot: '1330', replacementDecision: 'NONE', remarks: 'from chat', status: 'PENDING' }}
          initialPairs={[{ workshop: '', scope: 'Open Rental' }]}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByRole('dialog', { name: /SNR995T/ })).toBeTruthy();
    expect((screen.getByLabelText('Remarks') as HTMLTextAreaElement).value).toBe('from chat');

    fireEvent.submit(document.getElementById('create-job-form') as HTMLFormElement);
    await waitFor(() =>
      expect(onCreated).toHaveBeenCalledWith(
        { id: 'job-1', effectiveSlot: '1330', movedToWaitlist: false, preOpenWarning: null },
        { vehicleNumber: 'SNR995T', date: '2026-12-09' },
      ),
    );
    const post = fetchMock.mock.calls.find(([u]) => u === '/api/detailing') as unknown as [string, RequestInit];
    const body = JSON.parse(String(post[1].body));
    expect(body).toMatchObject({ vehicleNumber: 'SNR995T', date: '2026-12-09', timeSlot: '1330', jobScope: 'Open Rental', replacementDecision: 'NONE' });
  });
});
