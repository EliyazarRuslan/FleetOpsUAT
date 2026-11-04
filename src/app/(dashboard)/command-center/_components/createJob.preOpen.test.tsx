// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CreateJobModal from './CreateJobModal';

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock('@/components/ui/Toast', () => ({ toast: toastMock }));

// The modal's side lookups (roster, job types, workshops, fleet autofill) are not under test.
vi.mock('../_lib/useCurrentUserName', () => ({ useCurrentUserName: () => 'Test User' }));
vi.mock('../_lib/useJobTypes', () => ({ useJobTypes: () => [] }));
vi.mock('../_lib/useWorkshops', () => ({ useWorkshops: () => [] }));
vi.mock('../_lib/useCcrRoster', () => ({ useCcrRoster: () => [] }));
vi.mock('../_lib/useFleetAutofill', () => ({
  useFleetAutofill: () => ({ lookupState: 'idle', fleetInfo: null, lookupVehicle: vi.fn() }),
}));
// The submit gate (scope pairs, replacement decision) is covered elsewhere; this file tests the guard wiring.
vi.mock('@/components/ui/form/missingFields', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui/form/missingFields')>()),
  missingFields: () => [],
}));
// A plain input stands in for the plate / customer lookups (they fetch master lists).
vi.mock('@/components/ui/form/LookupCombobox', () => ({
  default: ({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) => (
    <label htmlFor={id}>
      {label}
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  ),
}));

type Reply = { status: number; body: unknown };

const PLATE = 'SBA1234A';
const HINT = { plate: PLATE, kind: 'NOT_PASSED', checkId: 'chk-1', ref: 'POC-2026-00012', status: 'IN_PREP', mode: 'block' };
const ACCIDENT_409: Reply = {
  status: 409,
  body: { code: 'ACCIDENT_HOLD', plate: PLATE, caseId: 'case-1', incidentNo: 'ACC-1', status: 'OPEN', canOverride: true, error: 'On hold' },
};
const PREOPEN_409: Reply = {
  status: 409,
  body: { code: 'PREOPEN_REQUIRED', plate: PLATE, kind: 'NOT_PASSED', checkId: 'chk-1', ref: 'POC-2026-00012', status: 'IN_PREP', canOverride: true, error: 'Not QC-passed' },
};
const OK_CREATE: Reply = { status: 201, body: { success: true, data: { id: 'job-1', movedToWaitlist: false, effectiveSlot: 'OPEN_RENTAL' } } };

/** fetch stub: GET /api/pre-open/status → `status`; POSTs answer from `posts` in order. */
function stubFetch(posts: Reply[], status: Reply = { status: 200, body: { success: true, data: HINT } }) {
  const queue = [...posts];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const reply = init?.method === 'POST'
      ? (queue.shift() ?? { status: 500, body: {} })
      : String(url).startsWith('/api/pre-open/status') ? status : { status: 404, body: {} };
    return { ok: reply.status < 400, status: reply.status, json: async () => reply.body };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const postBodies = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);
const statusCalls = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/pre-open/status'));

function renderModal(initialSlot: string) {
  const onCreated = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CreateJobModal date="2026-11-05" pics={[]} initialSlot={initialSlot} onClose={vi.fn()} onCreated={onCreated} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText('Vehicle plate'), { target: { value: PLATE } });
  return onCreated;
}

function submitForm() {
  const form = document.getElementById('create-job-form');
  if (!form) throw new Error('create-job-form not rendered');
  fireEvent.submit(form);
}

function overrideWith(confirmLabel: string, reason: string) {
  fireEvent.change(screen.getByLabelText(/Reason for the override/), { target: { value: reason } });
  fireEvent.click(screen.getByRole('button', { name: confirmLabel }));
}

beforeEach(() => {
  toastMock.success.mockReset();
  toastMock.error.mockReset();
  toastMock.warning.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('CreateJobModal pre-open wiring', () => {
  it('flag off: no status fetch, no alert, body carries no pre-open key', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', '');
    const fetchMock = stubFetch([OK_CREATE]);
    const onCreated = renderModal('OPEN_RENTAL');
    submitForm();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(statusCalls(fetchMock)).toHaveLength(0);
    expect(screen.queryByText(/pre-open/)).toBeNull();
    expect(Object.keys(postBodies(fetchMock)[0]).some((k) => k.startsWith('preOpen'))).toBe(false);
    expect(toastMock.warning).not.toHaveBeenCalled();
  });

  it('Open Rental slot: the hint is fetched for the delivered plate and shown on the Vehicle card', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    const fetchMock = stubFetch([]);
    renderModal('OPEN_RENTAL');
    await screen.findByText(/SBA1234A pre-open POC-2026-00012 is In prep/);
    expect(statusCalls(fetchMock)[0][0]).toBe('/api/pre-open/status?plate=SBA1234A');
  });

  it('servicing slot: no alert and no status fetch', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    const fetchMock = stubFetch([OK_CREATE]);
    const onCreated = renderModal('0930');
    submitForm();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(statusCalls(fetchMock)).toHaveLength(0);
    expect(screen.queryByText(/pre-open/)).toBeNull();
  });

  it('accident 409 → retry with the accident reason; pre-open 409 → retry with both reasons', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    const fetchMock = stubFetch([ACCIDENT_409, PREOPEN_409, OK_CREATE]);
    const onCreated = renderModal('OPEN_RENTAL');
    submitForm();
    await screen.findByText('Override accident hold?');
    overrideWith('Override and book', 'Customer accepted the dent');
    await screen.findByText('Deliver without QC sign-off?');
    overrideWith('Override and continue', 'Customer waiting, walked round');
    await waitFor(() => expect(onCreated).toHaveBeenCalled());

    const [first, second, third] = postBodies(fetchMock);
    expect(first.accidentHoldOverride).toBeUndefined();
    expect(first.preOpenOverride).toBeUndefined();
    expect(second.accidentHoldOverride).toEqual({ reason: 'Customer accepted the dent' });
    expect(second.preOpenOverride).toBeUndefined();
    expect(third.accidentHoldOverride).toEqual({ reason: 'Customer accepted the dent' });
    expect(third.preOpenOverride).toEqual({ reason: 'Customer waiting, walked round' });
    // Both 409s went to their dialogs, never to the form's error line.
    expect(screen.queryByText('On hold')).toBeNull();
    expect(screen.queryByText('Not QC-passed')).toBeNull();
  });

  it('warn mode: a preOpenWarning in the response shows a warning toast', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    stubFetch([{ status: 201, body: { ...(OK_CREATE.body as object), preOpenWarning: { ...HINT, mode: undefined } } }]);
    const onCreated = renderModal('OPEN_RENTAL');
    submitForm();
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(toastMock.warning).toHaveBeenCalledWith(expect.stringContaining('SBA1234A pre-open POC-2026-00012 is In prep'));
  });
});
