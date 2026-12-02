// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';

const m = vi.hoisted(() => ({
  get: vi.fn(), post: vi.fn(), upload: vi.fn(), clear: vi.fn(), token: 'tok' as string | null,
}));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a), post: (...a: unknown[]) => m.post(...a) },
  getMobileToken: () => m.token,
}));
vi.mock('@/lib/offline/useStableClientId', () => ({ useStableClientId: () => '1b4e28ba-2fa1-41d2-883f-0016d3cca427' }));
vi.mock('@/lib/offline/clientId', () => ({ clearStableClientId: m.clear }));
vi.mock('../../_lib/uploadDetailingPhotos', () => ({ uploadDetailingPhotosDetailed: m.upload }));
vi.mock('@/components/mobile/MobilePhotoPicker', () => ({
  default: ({ onChange, label }: { onChange: (p: PickedPhoto[]) => void; label?: string }) => (
    <button type="button" onClick={() => onChange([{ file: new File([], 'p.jpg'), previewUrl: 'blob:p', kind: 'image' }])}>{label}</button>
  ),
}));

import { MobileApiError, MobileNetworkError } from '@/lib/mobile/client';
import { BACK_TO_BACK_EMPTY_LIST, BACK_TO_BACK_NEEDS_SIGNAL } from '@/lib/backToBack/copy';
import BackToBackSheet, { type BackToBackSheetProps } from './BackToBackSheet';
import { reasonError, REASON_REQUIRED } from './useBackToBackFlow';

const VEHICLES = { vehicles: [{ plate: 'SGB2222B', model: 'Hiace', agreementNo: 'AG-7' }], emptyMessage: null };

function renderSheet(over: Partial<BackToBackSheetProps> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props: BackToBackSheetProps = {
    isOpen: true, onClose: vi.fn(), jobId: 'job-R', customerVehicle: 'SNB1234A', replacementVehicle: 'SKA5678B',
    company: 'Acme Pte Ltd', online: true, extraBody: () => ({ numberOfDetail: 1, majorJobClaim: '25' }), onConfirmed: vi.fn(), ...over,
  };
  render(<QueryClientProvider client={qc}><BackToBackSheet {...props} /></QueryClientProvider>);
  return props;
}

async function toConfirm(reason = 'NOT_ON_SITE') {
  fireEvent.click(await screen.findByRole('button', { name: /SGB2222B/ }));
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: reason } });
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
}

const calledUrls = () => [...m.get.mock.calls, ...m.post.mock.calls].map((c) => String(c[0]));

beforeEach(() => {
  vi.clearAllMocks();
  m.token = 'tok';
  m.get.mockResolvedValue(VEHICLES);
  m.post.mockResolvedValue({ id: 4, bJobId: 'job-B', actualVehicle: 'SGB2222B' });
  m.upload.mockResolvedValue({ urls: ['/uploads/mobile/p.jpg'], queued: 0, rejected: [] });
});
afterEach(cleanup);

describe('VehiclePicker', () => {
  it('asks the eligible list of this job', async () => {
    renderSheet();
    expect(await screen.findByRole('button', { name: /SGB2222B/ })).toBeTruthy();
    expect(m.get).toHaveBeenCalledWith('/api/mobile/assignments/job-R/back-to-back/eligible', expect.anything());
  });

  it('empty list → "No vehicle available for Back-To-Back" and Back to the existing paths', async () => {
    m.get.mockResolvedValue({ vehicles: [], emptyMessage: BACK_TO_BACK_EMPTY_LIST });
    const props = renderSheet();
    expect(await screen.findByText('No vehicle available for Back-To-Back')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(props.onClose).toHaveBeenCalled();
  });

  it('a scope refusal shows the server message', async () => {
    m.get.mockRejectedValue(new MobileApiError('Back-To-Back is only on the Returning of Vehicle visit.', 409, 'NOT_RETURN_VISIT'));
    renderSheet();
    expect(await screen.findByText('Back-To-Back is only on the Returning of Vehicle visit.')).toBeTruthy();
  });

  it('offline → "Back-To-Back needs signal"', async () => {
    renderSheet({ online: false });
    expect(await screen.findByText(BACK_TO_BACK_NEEDS_SIGNAL)).toBeTruthy();
  });
});

describe('ReasonStep validation', () => {
  it('reasonError: a reason is required; Other needs text', () => {
    const d = { reason: '' as const, reasonText: '', remark: '', photo: null };
    expect(reasonError(d)).toBe(REASON_REQUIRED);
    expect(reasonError({ ...d, reason: 'OTHER' })).toBe('Say why, for Other.');
    expect(reasonError({ ...d, reason: 'OTHER', reasonText: '  ' })).toBe('Say why, for Other.');
    expect(reasonError({ ...d, reason: 'OTHER', reasonText: 'Customer away' })).toBeNull();
    expect(reasonError({ ...d, reason: 'CUSTOMER_REQUEST' })).toBeNull();
  });

  it('offers the three reasons; Next without one stays and says why', async () => {
    renderSheet();
    fireEvent.click(await screen.findByRole('button', { name: /SGB2222B/ }));
    const options = [...(screen.getByLabelText('Reason') as HTMLSelectElement).options].map((o) => o.text);
    expect(options).toEqual(['Pick a reason', 'Replacement vehicle not on site', 'Customer request', 'Other']);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText(REASON_REQUIRED)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'OTHER' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Say why, for Other.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('What happened?'), { target: { value: 'Keys locked in' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('button', { name: 'Confirm Back-To-Back' })).toBeTruthy();
  });
});

describe('ConfirmStep and the confirm', () => {
  it('shows the exact sentence', async () => {
    renderSheet();
    await toConfirm();
    expect(screen.getByText('You will hand over SNB1234A and collect SGB2222B. Replacement SKA5678B stays with Acme Pte Ltd until rescheduled.')).toBeTruthy();
  });

  it('names the company the server will store (from the eligible list), not the card’s', async () => {
    m.get.mockResolvedValue({ ...VEHICLES, company: 'Acme Holdings' });
    renderSheet({ company: null });
    await toConfirm();
    expect(screen.getByText('You will hand over SNB1234A and collect SGB2222B. Replacement SKA5678B stays with Acme Holdings until rescheduled.')).toBeTruthy();
  });

  it('falls back to the card’s company when the server sent none', async () => {
    m.get.mockResolvedValue({ ...VEHICLES, company: null });
    renderSheet({ company: 'Card Co' });
    await toConfirm();
    expect(screen.getByText(/stays with Card Co until rescheduled\./)).toBeTruthy();
  });

  it('success: POSTs the confirm (with the Return claim stamp), never /return, and reports B', async () => {
    const props = renderSheet();
    await toConfirm('OTHER'); // Other with no text yet: stays on the reason step
    fireEvent.change(screen.getByLabelText('What happened?'), { target: { value: 'Keys locked in' } });
    fireEvent.change(screen.getByLabelText('Remark (optional)'), { target: { value: 'Called office' } });
    fireEvent.click(screen.getByRole('button', { name: 'Photo (optional)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm Back-To-Back' }));
    await waitFor(() => expect(props.onConfirmed).toHaveBeenCalledWith({ id: 4, bJobId: 'job-B', actualVehicle: 'SGB2222B', plate: 'SGB2222B' }));
    expect(m.post).toHaveBeenCalledWith('/api/mobile/assignments/job-R/back-to-back', {
      plate: 'SGB2222B', reason: 'OTHER', reasonText: 'Keys locked in', remark: 'Called office', photoUrl: '/uploads/mobile/p.jpg',
      clientRequestId: '1b4e28ba-2fa1-41d2-883f-0016d3cca427', numberOfDetail: 1, majorJobClaim: '25',
    });
    expect(m.upload).toHaveBeenCalledWith([expect.objectContaining({ kind: 'image' })], 'tok', 'SNB1234A', 'job-R');
    expect(calledUrls().some((u) => u.endsWith('/return'))).toBe(false);
    expect(m.clear).toHaveBeenCalledWith('back-to-back:job-R');
  });

  it('a listed reason sends no reason text', async () => {
    renderSheet();
    await toConfirm('CUSTOMER_REQUEST');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Back-To-Back' }));
    await waitFor(() => expect(m.post).toHaveBeenCalled());
    expect(m.post.mock.calls[0][1]).not.toHaveProperty('reasonText');
    expect(m.post.mock.calls[0][1]).not.toHaveProperty('photoUrl');
  });

  it('refusal: the server message inline, nothing reported, the id kept for a retry', async () => {
    m.post.mockRejectedValue(new MobileApiError('That vehicle cannot be collected for Back-To-Back.', 422, 'NOT_ELIGIBLE'));
    const props = renderSheet();
    await toConfirm();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Back-To-Back' }));
    expect(await screen.findByText('That vehicle cannot be collected for Back-To-Back.')).toBeTruthy();
    expect(props.onConfirmed).not.toHaveBeenCalled();
    expect(m.clear).not.toHaveBeenCalled();
  });

  it('no signal at confirm → "Back-To-Back needs signal"', async () => {
    m.post.mockRejectedValue(new MobileNetworkError('offline'));
    renderSheet();
    await toConfirm();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Back-To-Back' }));
    expect(await screen.findByText(BACK_TO_BACK_NEEDS_SIGNAL)).toBeTruthy();
  });

  it('a photo that did not upload stops the confirm (only /uploads/ URLs are sent)', async () => {
    m.upload.mockResolvedValue({ urls: [], queued: 1, rejected: [] });
    renderSheet();
    fireEvent.click(await screen.findByRole('button', { name: /SGB2222B/ }));
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'NOT_ON_SITE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Photo (optional)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm Back-To-Back' }));
    expect(await screen.findByText('The photo could not be sent. Try again, or remove it.')).toBeTruthy();
    expect(m.post).not.toHaveBeenCalled();
  });

  it('a replay reports the B plate the server stored, not this pick', async () => {
    m.post.mockResolvedValue({ id: 4, bJobId: 'job-B', actualVehicle: 'SGB7777Z' });
    const props = renderSheet();
    await toConfirm();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Back-To-Back' }));
    await waitFor(() => expect(props.onConfirmed).toHaveBeenCalledWith(expect.objectContaining({ bJobId: 'job-B', plate: 'SGB7777Z' })));
  });

  it('closing is ignored while the confirm is in flight', async () => {
    let finish: (v: unknown) => void = () => {};
    m.post.mockReturnValue(new Promise((r) => { finish = r; }));
    const props = renderSheet();
    await toConfirm();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Back-To-Back' }));
    await waitFor(() => expect(m.post).toHaveBeenCalled());
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(props.onClose).not.toHaveBeenCalled();
    finish({ id: 4, bJobId: 'job-B', actualVehicle: 'SGB2222B' });
    await waitFor(() => expect(props.onConfirmed).toHaveBeenCalled());
  });

  it('Escape closes it when nothing is in flight (back to the check)', async () => {
    const props = renderSheet();
    await screen.findByRole('button', { name: /SGB2222B/ });
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalled();
  });
});
