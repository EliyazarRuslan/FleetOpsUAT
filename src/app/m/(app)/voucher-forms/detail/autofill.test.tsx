/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VehicleVoucherForm, VoucherFormData, VoucherSignature } from '@/lib/vehicleVouchers/types';
import type { SubmitOrQueueInput } from '@/lib/offline/submitOrQueue';

const m = vi.hoisted(() => ({ get: vi.fn(), submit: vi.fn(), form: null as unknown }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams('id=42'),
}));
vi.mock('@/lib/mobile/auth-context', () => ({ useMobileAuth: () => ({ user: { fullName: 'Tan Ah Kow' } }) }));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a), post: vi.fn() },
  getMobileToken: () => 'tok',
}));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ useOfflineQueue: () => ({ items: [], online: true, pending: 0, failed: 0, storageError: false }) }));
vi.mock('@/lib/offline/submitOrQueue', () => ({ submitOrQueue: (input: unknown) => m.submit(input) }));
vi.mock('@/lib/offline/queue', () => ({ listQueued: vi.fn(async () => []) }));
vi.mock('@/lib/offline/idbStorage', () => ({ idbStorage: { getItem: vi.fn(async () => null), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('@/lib/vehicleCondition/flag', () => ({ conditionEnabled: () => false }));
vi.mock('@/components/security/CspImage', () => ({ default: ({ alt }: { alt: string }) => <span>{alt}</span> }));
vi.mock('@/components/mobile/SignaturePad', () => ({ default: () => <span>pad</span> }));

import VoucherFormEditorPage from './page';

const HINT = 'Copied from Open rental — change anything that is different.';
const sig = (slotKey: string): VoucherSignature => ({ slotKey, name: 'Lim', url: `/uploads/${slotKey}.png`, signedAt: '2026-11-17T02:00:00Z' });
const OPEN_SIGNED = { signatures: [sig('open-hirer')], sectionLocks: { details: '2026-11-17T02:00:00Z', open: '2026-11-17T02:00:00Z' } };
const OPEN: VoucherFormData = {
  'details.hirer': 'Tan', 'details.makeModel': 'Corolla', 'details.vehicleRegNo': 'SNB1234A',
  'open.date': '2026-11-17', 'open.time': '09:30', 'open.remoteKeySet': 'Qty 2',
  'open.floorMats': 'Missing', 'open.floorMats.detail': 'rear left', 'open.ack': true, 'open.staff': 'Lim',
};

function voucher(over: Partial<VehicleVoucherForm> = {}): VehicleVoucherForm {
  return {
    id: 42, voucherNo: 'VF-000042', voucherType: 'rental-st-passenger', status: 'DRAFT', jobId: null,
    vehicleNumber: 'SNB1234A', company: 'Acme', formData: OPEN, signatures: [], pdfUrl: null,
    createdByName: null, createdAt: '2026-11-17T01:00:00Z', updatedAt: null, signedAt: null, ...over,
  } as VehicleVoucherForm;
}

function renderPage(form: VehicleVoucherForm) {
  m.form = form;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <VoucherFormEditorPage />
    </QueryClientProvider>,
  );
  return { ...view, qc };
}

const section = (container: HTMLElement, key: string) => container.querySelector(`#voucher-section-${key}`) as HTMLElement;
/** The section card once the voucher has loaded. */
const findSection = (container: HTMLElement, key: string) =>
  waitFor(() => {
    const el = section(container, key);
    if (!el) throw new Error(`section ${key} not rendered yet`);
    return el;
  });
const chip = (sec: HTMLElement, row: string, option: string) =>
  within(within(sec).getByRole('group', { name: row })).getByRole('button', { name: option });
const draftSaves = () =>
  m.submit.mock.calls.map((c) => c[0] as SubmitOrQueueInput).filter((c) => c.kind === 'voucher-draft').map((c) => (c.body as { formData: VoucherFormData }).formData);

beforeEach(() => {
  m.get.mockImplementation(async (url: string) => (url.endsWith('/prefill') ? { sections: [] } : m.form));
  m.submit.mockImplementation(async () => ({ status: 'sent', data: m.form }));
});
afterEach(async () => {
  cleanup();
  // An unmount flushes a still-debounced edit (async) — let it land before the mocks reset, not in the next test.
  await new Promise((r) => setTimeout(r, 0));
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('B — Close starts from Open', () => {
  it('Close shows Open’s answers, flagged detail included, with the hint; the acknowledgement stays unticked; it is saved like a typed answer', async () => {
    const { container } = renderPage(voucher(OPEN_SIGNED));
    const close = await findSection(container, 'close');
    await waitFor(() => expect(chip(close, 'Remote / key set', 'Qty 2')).toHaveAttribute('aria-pressed', 'true'));
    expect(chip(close, 'Floor mats', 'Missing')).toHaveAttribute('aria-pressed', 'true');
    expect(within(close).getByRole('textbox', { name: 'Floor mats — Missing pieces' })).toHaveValue('rear left');
    expect(within(close).getByText(HINT)).toBeInTheDocument();
    expect(within(section(container, 'open')).queryByText(HINT)).toBeNull();
    expect(within(close).getByRole('button', { name: 'Vehicle returned as recorded' })).toHaveAttribute('aria-pressed', 'false');

    await waitFor(() => expect(draftSaves().length).toBeGreaterThan(0), { timeout: 2000 });
    expect(draftSaves().at(-1)).toMatchObject({
      'close.remoteKeySet': 'Qty 2', 'close.floorMats': 'Missing', 'close.floorMats.detail': 'rear left',
    });
    expect(draftSaves().at(-1)).not.toHaveProperty('close.ack');
  });

  it('an answer already on Close is kept', async () => {
    const { container } = renderPage(voucher({ ...OPEN_SIGNED, formData: { ...OPEN, 'close.remoteKeySet': 'Qty 1' } }));
    const close = await findSection(container, 'close');
    await waitFor(() => expect(chip(close, 'Floor mats', 'Missing')).toHaveAttribute('aria-pressed', 'true'));
    expect(chip(close, 'Remote / key set', 'Qty 1')).toHaveAttribute('aria-pressed', 'true');
    expect(chip(close, 'Remote / key set', 'Qty 2')).toHaveAttribute('aria-pressed', 'false');
  });


  it('while Open is unsigned nothing is copied and Close stays folded', async () => {
    const { container } = renderPage(voucher());
    const close = await findSection(container, 'close');
    expect(screen.queryByText(HINT)).toBeNull();
    expect(within(close).queryByRole('group')).toBeNull(); // folded: a later visit
    await new Promise((r) => setTimeout(r, 900));
    expect(draftSaves()).toEqual([]);
  });
});

describe('C — date and time', () => {
  it('an existing draft with a blank Open date and time gets them on opening; nothing on Close', async () => {
    const { container } = renderPage(voucher({ formData: { 'details.hirer': 'Tan' } }));
    const open = await findSection(container, 'open');
    await waitFor(() => expect(within(open).getByLabelText('Date out')).not.toHaveValue(''));
    expect(within(open).getByLabelText('Time out')).not.toHaveValue('');
    await waitFor(() => expect(draftSaves().length).toBeGreaterThan(0), { timeout: 2000 });
    expect(Object.keys(draftSaves().at(-1)!).filter((k) => k.startsWith('close.'))).toEqual([]);
  });

  it('exchange: the first edit of a stage stamps its date and time', async () => {
    const { container } = renderPage(voucher({ voucherType: 'exchange-passenger', formData: { 'details.companyName': 'Acme' } }));
    const custOut = await findSection(container, 'cust-out');
    expect(within(custOut).getByLabelText('Date out')).toHaveValue('');
    fireEvent.change(within(custOut).getByRole('textbox', { name: 'Belongings' }), { target: { value: 'Umbrella' } });
    expect(within(custOut).getByLabelText('Date out')).not.toHaveValue('');
    expect(within(section(container, 'cust-in')).getByLabelText('Date in')).toHaveValue('');
    expect(screen.queryByText(HINT)).toBeNull();
  });
});

describe('C — rental Close is dated when the CCR starts it, not at handover', () => {
  // 02:00 UTC = 10:00 Singapore (handover); 06:05 UTC three days later = 14:05 Singapore (return).
  const T1 = new Date('2026-11-17T02:00:00Z');
  const T2 = new Date('2026-11-20T06:05:00Z');
  const atClock = (when: Date) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(when);
  };
  const closeWhen = (close: HTMLElement) => [
    within(close).getByLabelText('Date in'), within(close).getByLabelText('Time in'),
  ] as const;
  const COPIED_CLOSE = { 'close.remoteKeySet': 'Qty 2', 'close.floorMats': 'Missing', 'close.floorMats.detail': 'rear left' };

  it('signing Open in this session copies Open’s answers but leaves Close’s date and time blank, saving none', async () => {
    atClock(T1);
    const { container, qc } = renderPage(voucher());
    await findSection(container, 'open');
    const signed = voucher({ ...OPEN_SIGNED, updatedAt: '2026-11-17T02:00:05Z' });
    m.form = signed;
    act(() => qc.setQueryData(['mobile-voucher-form', '42'], signed));
    const close = section(container, 'close');
    await waitFor(() => expect(chip(close, 'Remote / key set', 'Qty 2')).toHaveAttribute('aria-pressed', 'true'));
    const [date, time] = closeWhen(close);
    expect(date).toHaveValue('');
    expect(time).toHaveValue('');
    expect(within(close).getByText(HINT)).toBeInTheDocument();
    await waitFor(() => expect(draftSaves().length).toBeGreaterThan(0), { timeout: 2000 });
    expect(draftSaves().at(-1)).toMatchObject(COPIED_CLOSE);
    expect(draftSaves().at(-1)).not.toHaveProperty('close.date');
    expect(draftSaves().at(-1)).not.toHaveProperty('close.time');
  });

  it('the first Close edit stamps both with the time of that edit', async () => {
    atClock(T1);
    const { container } = renderPage(voucher(OPEN_SIGNED));
    const close = await findSection(container, 'close');
    await waitFor(() => expect(chip(close, 'Remote / key set', 'Qty 2')).toHaveAttribute('aria-pressed', 'true'));
    vi.setSystemTime(T2);
    fireEvent.click(chip(close, 'Remote / key set', 'Qty 1'));
    const [date, time] = closeWhen(close);
    expect(date).toHaveValue('2026-11-20');
    expect(time).toHaveValue('14:05');
    await waitFor(() => expect(draftSaves().at(-1)).toMatchObject({ 'close.date': '2026-11-20', 'close.time': '14:05' }), { timeout: 2000 });
  });

  it('a date the CCR typed is never overwritten by the edit stamp', async () => {
    atClock(T2);
    const { container } = renderPage(voucher({ ...OPEN_SIGNED, formData: { ...OPEN, 'close.date': '2026-11-19' } }));
    const close = await findSection(container, 'close');
    await waitFor(() => expect(chip(close, 'Remote / key set', 'Qty 2')).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(chip(close, 'Remote / key set', 'Qty 1'));
    const [date, time] = closeWhen(close);
    expect(date).toHaveValue('2026-11-19');
    expect(time).toHaveValue('14:05');
  });

  it('reopening on a later day with Close untouched: still blank, the note still shows, nothing saved', async () => {
    atClock(T2);
    const { container } = renderPage(voucher({ ...OPEN_SIGNED, formData: { ...OPEN, ...COPIED_CLOSE } }));
    const close = await findSection(container, 'close');
    expect(await within(close).findByText(HINT)).toBeInTheDocument();
    const [date, time] = closeWhen(close);
    await new Promise((r) => setTimeout(r, 900));
    expect(date).toHaveValue('');
    expect(time).toHaveValue('');
    expect(draftSaves()).toEqual([]);
  });
});

describe('D / G — old stored values read in the new shape', () => {
  it('the two old remarks boxes show joined in Remarks', async () => {
    const { container } = renderPage(voucher({ formData: { ...OPEN, 'open.exteriorRemarks': 'Dent', 'open.interiorRemarks': 'Stain' } }));
    const open = await findSection(container, 'open');
    expect(within(open).getByRole('textbox', { name: 'Remarks' })).toHaveValue('Exterior: Dent / Interior: Stain');
  });

  it('an old cashcard Y shows as Yes', async () => {
    const { container } = renderPage(voucher({ voucherType: 'exchange-passenger', formData: { 'cust-in.cashcard': 'Y' } }));
    const custIn = await findSection(container, 'cust-in');
    expect(chip(custIn, 'Cashcard', 'Yes')).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('exchange — one tab per vehicle', () => {
  const exchange = (over: Partial<VehicleVoucherForm> = {}) =>
    voucher({ voucherType: 'exchange-passenger', formData: { 'details.companyName': 'Acme' }, ...over });
  const shown = (container: HTMLElement, key: string) => !section(container, key).closest('.hidden');

  it('opens on the customer vehicle; the replacement stages wait behind their tab, Details stays', async () => {
    const { container } = renderPage(exchange());
    await findSection(container, 'cust-in');
    expect(screen.getByRole('tab', { name: /Customer vehicle/ })).toHaveAttribute('aria-selected', 'true');
    expect(['details', 'cust-in', 'cust-out', 'repl-out', 'repl-in'].map((k) => shown(container, k))).toEqual([true, true, true, false, false]);

    fireEvent.click(screen.getByRole('tab', { name: /Replacement vehicle/ }));
    expect(['details', 'cust-in', 'cust-out', 'repl-out', 'repl-in'].map((k) => shown(container, k))).toEqual([true, false, false, true, true]);
  });

  it('shows only the tab’s two signatures, each named by its hand-over', async () => {
    const { container } = renderPage(exchange({ signatures: [sig('cust-in-customer')] }));
    await findSection(container, 'cust-in');
    expect(screen.getByText('1/2 signed')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-slot]')).toHaveLength(2);
    expect(within(container.querySelector('[data-slot="cust-in-customer"]') as HTMLElement).getByText('Check-in · Customer’s car arrives for service')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Customer vehicle/ })).toHaveTextContent('1 of 2 signed');

    fireEvent.click(screen.getByRole('tab', { name: /Replacement vehicle/ }));
    expect(screen.getByText('0/2 signed')).toBeInTheDocument();
    expect(container.querySelector('[data-slot="repl-out-customer"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="cust-in-customer"]')).toBeNull();
  });

  it('a rental has no tabs', async () => {
    const { container } = renderPage(voucher());
    await findSection(container, 'open');
    expect(screen.queryByRole('tablist', { name: 'Vehicle' })).toBeNull();
  });
});
