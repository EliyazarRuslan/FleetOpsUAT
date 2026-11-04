// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CheckOutModal from './CheckOutModal';
import ExchangeButton from './ExchangeButton';
import { buildRentalPayload, EMPTY_FORM } from './rentalEventForm.shared';

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock('@/components/ui/Toast', () => ({ toast: toastMock }));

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

/** fetch stub: GET /api/pre-open/status → `status`; POSTs answer from `posts` in order. */
function stubFetch(posts: Reply[], status: Reply = { status: 200, body: { success: true, data: HINT } }) {
  const queue = [...posts];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const reply = init?.method === 'POST' ? (queue.shift() ?? { status: 500, body: {} }) : url.startsWith('/api/pre-open/status') ? status : { status: 404, body: {} };
    return { ok: reply.status < 400, status: reply.status, json: async () => reply.body };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const postBodies = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([, init]) => String(init?.body));
const statusCalls = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/pre-open/status'));

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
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

const OK_CHECKOUT: Reply = { status: 201, body: { success: true, data: { eventId: 'ev-1' } } };
const BASE_CHECKOUT = JSON.stringify(buildRentalPayload(PLATE, EMPTY_FORM));

function renderCheckOut(onClose = vi.fn()) {
  wrap(<CheckOutModal open vehicleNumber={PLATE} preOpenJobId="job-1" onClose={onClose} />);
  return onClose;
}

describe('CheckOutModal pre-open wiring', () => {
  it('flag off: no status fetch, no alert, body byte-identical to today (no preOpenJobId)', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', '');
    const fetchMock = stubFetch([OK_CHECKOUT]);
    const onClose = renderCheckOut();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm check out' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(postBodies(fetchMock)).toEqual([BASE_CHECKOUT]);
    expect(statusCalls(fetchMock)).toHaveLength(0);
    expect(screen.queryByText(/pre-open/)).toBeNull();
    expect(toastMock.warning).not.toHaveBeenCalled();
  });

  it('flag on: shows the pre-open alert and sends the Open Rentals job id as preOpenJobId', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    const fetchMock = stubFetch([OK_CHECKOUT]);
    const onClose = renderCheckOut();
    await screen.findByText(/SBA1234A pre-open POC-2026-00012 is In prep/);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm check out' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(JSON.parse(postBodies(fetchMock)[0])).toEqual({ ...JSON.parse(BASE_CHECKOUT), preOpenJobId: 'job-1' });
  });

  it('accident 409 → retry with the accident reason; pre-open 409 → retry with both reasons', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    const fetchMock = stubFetch([ACCIDENT_409, PREOPEN_409, OK_CHECKOUT]);
    const onClose = renderCheckOut();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm check out' }));
    await screen.findByText('Override accident hold?');
    overrideWith('Override and book', 'Customer accepted the dent');
    await screen.findByText('Deliver without QC sign-off?');
    overrideWith('Override and continue', 'Customer waiting, walked round');
    await waitFor(() => expect(onClose).toHaveBeenCalled());

    const [first, second, third] = postBodies(fetchMock).map((b) => JSON.parse(b) as Record<string, unknown>);
    expect(first.accidentHoldOverride).toBeUndefined();
    expect(first.preOpenOverride).toBeUndefined();
    expect(second.accidentHoldOverride).toEqual({ reason: 'Customer accepted the dent' });
    expect(second.preOpenOverride).toBeUndefined();
    expect(third.accidentHoldOverride).toEqual({ reason: 'Customer accepted the dent' });
    expect(third.preOpenOverride).toEqual({ reason: 'Customer waiting, walked round' });
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it('warn mode: a preOpenWarning in the response shows a warning toast', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    stubFetch([{ status: 201, body: { ...(OK_CHECKOUT.body as object), preOpenWarning: { ...HINT, mode: undefined } } }]);
    const onClose = renderCheckOut();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm check out' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toastMock.success).toHaveBeenCalled();
    expect(toastMock.warning).toHaveBeenCalledWith(expect.stringContaining('SBA1234A pre-open POC-2026-00012 is In prep'));
  });
});

const OK_EXCHANGE: Reply = { status: 201, body: { success: true, data: { exchangeRef: 'EXC-1' } } };
const BASE_EXCHANGE = { outgoingVehicle: 'SCC1A', incomingVehicle: PLATE, issueVoucher: false };

async function openExchange() {
  wrap(<ExchangeButton defaultOutgoingVehicle="SCC1A" />);
  fireEvent.click(screen.getByRole('button', { name: 'Exchange vehicle' }));
  fireEvent.change(await screen.findByLabelText('Incoming (handed over)'), { target: { value: PLATE } });
}

describe('ExchangeButton pre-open wiring', () => {
  it('flag off: no status fetch, body unchanged', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', '');
    const fetchMock = stubFetch([OK_EXCHANGE]);
    await openExchange();
    fireEvent.click(screen.getByRole('button', { name: 'Record exchange' }));
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Exchange EXC-1 recorded'));
    expect(postBodies(fetchMock)).toEqual([JSON.stringify(BASE_EXCHANGE)]);
    expect(statusCalls(fetchMock)).toHaveLength(0);
  });

  it('flag on: alert for the incoming plate; accident then pre-open 409 retry with both reasons', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    const fetchMock = stubFetch([ACCIDENT_409, PREOPEN_409, OK_EXCHANGE]);
    await openExchange();
    await screen.findByText(/SBA1234A pre-open POC-2026-00012 is In prep/);
    expect(statusCalls(fetchMock)[0][0]).toBe('/api/pre-open/status?plate=SBA1234A');

    fireEvent.click(screen.getByRole('button', { name: 'Record exchange' }));
    await screen.findByText('Override accident hold?');
    overrideWith('Override and book', 'Customer accepted the dent');
    await screen.findByText('Deliver without QC sign-off?');
    overrideWith('Override and continue', 'Customer waiting, walked round');
    await waitFor(() => expect(toastMock.success).toHaveBeenCalled());

    const bodies = postBodies(fetchMock).map((b) => JSON.parse(b) as Record<string, unknown>);
    expect(bodies[1]).toEqual({ ...BASE_EXCHANGE, accidentHoldOverride: { reason: 'Customer accepted the dent' } });
    expect(bodies[2]).toEqual({
      ...BASE_EXCHANGE,
      accidentHoldOverride: { reason: 'Customer accepted the dent' },
      preOpenOverride: { reason: 'Customer waiting, walked round' },
    });
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it('warn mode: a preOpenWarning in the response shows a warning toast', async () => {
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
    stubFetch([{ status: 201, body: { ...(OK_EXCHANGE.body as object), preOpenWarning: { ...HINT, mode: undefined } } }]);
    await openExchange();
    fireEvent.click(screen.getByRole('button', { name: 'Record exchange' }));
    await waitFor(() => expect(toastMock.warning).toHaveBeenCalledWith(expect.stringContaining('SBA1234A pre-open POC-2026-00012 is In prep')));
  });
});
