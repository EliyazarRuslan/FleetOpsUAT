// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SameTripCard from './SameTripCard';

type Claim = { ccrName: string | null; ccrEmail: string | null; visitSeq: number | null; amount: number; approvalStatus: string | null; state: string; failed: boolean };
const claim = (state: string, over: Partial<Claim> = {}): Claim => ({ ccrName: 'Ravi', ccrEmail: 'r@x.sg', visitSeq: 1, amount: 2, approvalStatus: null, state, failed: false, ...over });
const member = (jobId: string, isSelf: boolean, claims: Claim[], over: Record<string, unknown> = {}) => ({
  jobId, vehicleNumber: isSelf ? 'SAA1111A' : 'SBB2222B', model: null, jobScope: 'Close Rental', status: 'PENDING',
  date: '2026-12-03', timeSlot: '0930', ccr: 'Ravi', isSelf, claims, ...over,
});

let trip: Record<string, unknown>;
let tripStatus = 200;
let tripBody: Record<string, unknown> | null = null;
let postResponse: { status: number; body: Record<string, unknown> };
const calls: Array<{ url: string; method: string; body?: string }> = [];

const linkedTrip = (canEdit = true) => ({
  tripId: 't1', canEdit,
  members: [member('job-1', true, [claim('PAYS')]), member('job-2', false, [claim('SAME_TRIP_ZERO', { amount: 0 })])],
});

function respond(url: string, init?: RequestInit) {
  const method = init?.method ?? 'GET';
  calls.push({ url, method, body: init?.body as string | undefined });
  const ok = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
  if (url.includes('/candidates')) return ok(200, { success: true, data: [{ id: 'job-9', vehicleNumber: 'SCC3333C', jobScope: 'Open Rental', status: 'IN_PROGRESS', date: '2026-12-03', ccr: 'Ravi', company: 'Acme', sameTripId: null, model: 'Toyota Camry', timeSlot: '0930' }] });
  if (method === 'POST') return ok(postResponse.status, postResponse.body);
  if (method === 'DELETE') return ok(200, { success: true, data: { unlinked: [], note: '' } });
  if (tripBody) return ok(tripStatus, tripBody);
  return ok(200, { success: true, data: trip });
}

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(client, 'invalidateQueries');
  const view = render(<QueryClientProvider client={client}><SameTripCard jobId="job-1" /></QueryClientProvider>);
  return { spy, view };
}

beforeEach(() => {
  trip = { tripId: null, canEdit: true, members: [] };
  tripStatus = 200; tripBody = null; calls.length = 0;
  postResponse = { status: 200, body: { success: true, data: { trip: linkedTrip(), retro: { amended: 0, needsManualAmend: [] } } } };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => respond(url, init)));
});
afterEach(cleanup);

async function pickCandidate() {
  fireEvent.click(await screen.findByRole('button', { name: 'Link job' }));
  fireEvent.change(screen.getByLabelText('Search jobs to link by plate'), { target: { value: 'SCC' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Link SCC3333C' }, { timeout: 2000 }));
}

describe('SameTripCard', () => {
  it('shows the empty state with a Link job button', async () => {
    renderCard();
    expect(await screen.findByText(/^Not linked\. Link jobs that are one trip/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Link job' })).toBeTruthy();
  });

  it('read-only and unlinked: the empty line only', async () => {
    trip = { tripId: null, canEdit: false, members: [] };
    renderCard();
    expect(await screen.findByText(/^Not linked/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('lists the other members with claim lines and Unlink', async () => {
    trip = linkedTrip();
    renderCard();
    expect(await screen.findByText('SBB2222B')).toBeTruthy();
    expect(screen.getByText('Ravi: SGD 0 — same trip')).toBeTruthy();
    expect(screen.getByText('Ravi: SGD 2 pays')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unlink SBB2222B from this trip' })).toBeTruthy();
  });

  it('a paying line shows the real amount, not a fixed $2', async () => {
    trip = { tripId: 't1', canEdit: false, members: [member('job-1', true, [claim('PAYS', { amount: 6 })]), member('job-2', false, [
      claim('PAYS', { ccrName: 'A', amount: 25 }), claim('PAYS', { ccrName: 'B', amount: 2.5 }),
      claim('NEEDS_MANUAL', { ccrName: 'C', failed: true, amount: 14 }),
    ])] };
    renderCard();
    expect(await screen.findByText('Ravi: SGD 6 pays')).toBeTruthy();
    expect(screen.getByText('A: SGD 25 pays')).toBeTruthy();
    expect(screen.getByText('B: SGD 2.50 pays')).toBeTruthy();
    expect(screen.getByText('C: Failed visit SGD 14 — deduct by hand')).toBeTruthy();
  });

  it('member rows show the board\'s status label, not the raw code', async () => {
    trip = { ...linkedTrip(false), members: [member('job-1', true, []), member('job-2', false, [], { status: 'READY_RETURN' })] };
    renderCard();
    expect(await screen.findByText('Ready to return')).toBeTruthy();
    expect(screen.queryByText('READY_RETURN')).toBeNull();
  });

  it('read-only linked: shows jobs and claims but no buttons', async () => {
    trip = linkedTrip(false);
    renderCard();
    expect(await screen.findByText('SBB2222B')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('maps each claim state to its words', async () => {
    trip = { tripId: 't1', canEdit: false, members: [member('job-1', true, []), member('job-2', false, [
      claim('APPROVED_NEEDS_AMEND', { ccrName: 'A' }), claim('NEEDS_MANUAL', { ccrName: 'B', failed: true }),
      claim('NEEDS_MANUAL', { ccrName: 'C' }), claim('NONE', { ccrName: 'D', amount: 0 }),
    ])] };
    renderCard();
    expect(await screen.findByText('A: Approved — amend by hand')).toBeTruthy();
    expect(screen.getByText('B: Failed visit SGD 2 — deduct by hand')).toBeTruthy();
    expect(screen.getByText('C: Still pays — amend by hand')).toBeTruthy();
    expect(screen.getByText('D: No claim yet')).toBeTruthy();
  });

  it('renders nothing when the feature is unavailable', async () => {
    tripStatus = 409; tripBody = { success: false, code: 'SAME_TRIP_UNAVAILABLE', error: 'off' };
    const { view } = renderCard();
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 30));
    expect(view.container.textContent).toBe('');
  });

  it('link flow: search, pick, confirm, POST, refresh claims', async () => {
    const { spy } = renderCard();
    await pickCandidate();
    expect(await screen.findByText('Pays once: the first visit of the trip pays SGD 2 and counts as a Job; the others pay SGD 0.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/detailing/job-1/same-trip');
    expect(JSON.parse(post.body!)).toEqual({ otherJobId: 'job-9' });
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['job-claims'] }));
  });

  it('picker rows show model, time slot and the status label', async () => {
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Link job' }));
    fireEvent.change(screen.getByLabelText('Search jobs to link by plate'), { target: { value: 'SCC' } });
    const row = await screen.findByRole('button', { name: 'Link SCC3333C' }, { timeout: 2000 });
    expect(row.textContent).toContain('Toyota Camry');
    expect(row.textContent).toContain('2026-12-03 0930');
    expect(row.textContent).toContain('In progress');
    expect(row.textContent).not.toContain('IN_PROGRESS');
  });

  it('the retro notice is a status region wrapping a real list', async () => {
    postResponse = { status: 200, body: { success: true, data: { trip: linkedTrip(), retro: { amended: 1, needsManualAmend: [] } } } };
    renderCard();
    await pickCandidate();
    fireEvent.click(await screen.findByRole('button', { name: 'Link' }));
    const region = await screen.findByRole('status');
    expect(region.tagName).not.toBe('UL');
    expect(region.querySelector('ul li')?.textContent).toBe('1 claim set to SGD 0.');
  });

  it('shows retro messages after a link', async () => {
    postResponse = { status: 200, body: { success: true, data: { trip: linkedTrip(), retro: {
      amended: 2, error: true,
      needsManualAmend: [
        { jobId: 'a', vehicleNumber: 'SBB2222B', ccr: 'Ravi', amount: 2, kind: 'CLAIM_APPROVED' },
        { jobId: 'b', vehicleNumber: 'SBB2222B', ccr: 'Ravi', amount: 2, kind: 'FAILED_VISIT' },
        { jobId: 'c', vehicleNumber: 'SBB2222B', ccr: 'Ravi', amount: 2, kind: 'INCENTIVE' },
        { jobId: 'd', vehicleNumber: 'SBB2222B', ccr: 'Ravi', amount: 2, kind: 'NO_EMAIL' },
      ] } } } };
    renderCard();
    await pickCandidate();
    fireEvent.click(await screen.findByRole('button', { name: 'Link' }));
    expect(await screen.findByText('2 claims set to SGD 0.')).toBeTruthy();
    expect(screen.getByText('Linked. Some claims could not be updated — check the claim lines below.')).toBeTruthy();
    expect(screen.getByText('SBB2222B · Ravi: Approved — amend by hand')).toBeTruthy();
    expect(screen.getByText('SBB2222B · Ravi: Failed visit SGD 2 — deduct by hand')).toBeTruthy();
    expect(screen.getByText('SBB2222B · Ravi: Incentive — remove by hand')).toBeTruthy();
    expect(screen.getByText('SBB2222B · Ravi: No CCR email — check by hand')).toBeTruthy();
  });

  it('shows the server message when the link is refused', async () => {
    postResponse = { status: 409, body: { success: false, code: 'CAP', error: 'A trip can hold up to 4 jobs.' } };
    renderCard();
    await pickCandidate();
    fireEvent.click(await screen.findByRole('button', { name: 'Link' }));
    expect((await screen.findByRole('alert')).textContent).toBe('A trip can hold up to 4 jobs.');
  });

  it('unlink flow: another member is a DELETE on that member id', async () => {
    trip = linkedTrip();
    const { spy } = renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Unlink SBB2222B from this trip' }));
    expect(await screen.findByText('Unlink this job? Claims already set to SGD 0 stay SGD 0 — amend by hand if needed.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
    expect(calls.find((c) => c.method === 'DELETE')!.url).toBe('/api/detailing/job-2/same-trip');
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['job-claims'] }));
  });

  it('unlink this job is a DELETE on this job id', async () => {
    trip = linkedTrip();
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Unlink this job from its trip' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')?.url).toBe('/api/detailing/job-1/same-trip'));
  });

  it('lists the linked jobs as plain rule-split rows, not a bordered box', async () => {
    trip = linkedTrip();
    renderCard();
    const list = (await screen.findByText('SBB2222B')).closest('ul');
    expect(list?.classList.contains('flat-rows')).toBe(true);
    expect(list?.className).not.toMatch(/\b(border|rounded-lg)\b/);
  });
});
