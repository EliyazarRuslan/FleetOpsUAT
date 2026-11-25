/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getVoucherTemplate, voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import type { VehicleVoucherForm, VoucherFormData, VoucherSignature } from '@/lib/vehicleVouchers/types';
import type { SubmitOrQueueInput } from '@/lib/offline/submitOrQueue';

const m = vi.hoisted(() => ({
  push: vi.fn(),
  back: vi.fn(),
  search: 'id=42',
  get: vi.fn(),
  post: vi.fn(),
  submit: vi.fn(),
  upload: vi.fn(),
  form: null as unknown,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: m.push, back: m.back }),
  useSearchParams: () => new URLSearchParams(m.search),
}));
vi.mock('@/lib/mobile/auth-context', () => ({ useMobileAuth: () => ({ user: { fullName: 'Tan Ah Kow' } }) }));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a), post: (...a: unknown[]) => m.post(...a) },
  getMobileToken: () => 'tok',
}));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ useOfflineQueue: () => ({ items: [], online: true, pending: 0, failed: 0, storageError: false }) }));
vi.mock('@/lib/offline/submitOrQueue', () => ({ submitOrQueue: (input: unknown) => m.submit(input) }));
vi.mock('@/lib/offline/queue', () => ({ listQueued: vi.fn(async () => []) }));
vi.mock('@/lib/offline/idbStorage', () => ({ idbStorage: { getItem: vi.fn(async () => null), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: (...a: unknown[]) => m.upload(...a) }));
vi.mock('@/lib/vehicleCondition/flag', () => ({ conditionEnabled: () => false }));
vi.mock('@/components/security/CspImage', () => ({ default: ({ alt }: { alt: string }) => <span>{alt}</span> }));
vi.mock('@/components/mobile/SignaturePad', () => ({
  default: ({ onChange, disabled }: { onChange: (b: Blob) => void; disabled?: boolean }) => (
    <button type="button" disabled={disabled} onClick={() => onChange(new Blob(['png'], { type: 'image/png' }))}>
      Draw
    </button>
  ),
}));

import VoucherFormEditorPage from './page';

const rental = getVoucherTemplate('rental-st-passenger');
const PDF = '/uploads/voucher-forms/42/11111111-2222-3333-4444-555555555555.pdf';

/** Every required answer filled, so no stage gate holds a signature back. */
function answered(): VoucherFormData {
  return Object.fromEntries(
    rental.sections.flatMap((s) => s.fields.filter((f) => f.required).map((f) => [voucherFieldValueKey(s.key, f.key), 'x'])),
  );
}

const sig = (slotKey: string): VoucherSignature => ({ slotKey, name: 'Lim', url: `/uploads/${slotKey}.png`, signedAt: '2026-11-17T02:00:00Z' });

function voucher(over: Partial<VehicleVoucherForm> = {}): VehicleVoucherForm {
  return {
    id: 42, voucherNo: 'VF-000042', voucherType: 'rental-st-passenger', status: 'DRAFT', jobId: null,
    vehicleNumber: 'SNB1234A', company: 'Acme', formData: answered(), signatures: [], pdfUrl: null,
    createdByName: null, createdAt: '2026-11-17T01:00:00Z', updatedAt: null, signedAt: null, ...over,
  } as VehicleVoucherForm;
}

const current = () => m.form as VehicleVoucherForm;
const setForm = (f: VehicleVoucherForm) => {
  m.form = f;
};
const setOnline = (v: boolean) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });
const calls = () => m.submit.mock.calls.map((c) => c[0] as SubmitOrQueueInput);
const generateCalls = () => calls().filter((c) => c.kind === 'voucher-generate');

/** A live sign lands on the server; the issue answers `issue` (default: interim PDF). */
function serverSigns(issue?: (input: SubmitOrQueueInput) => unknown) {
  m.upload.mockResolvedValue({ urls: ['/uploads/sig.png'], queued: 0, rejected: [] });
  m.submit.mockImplementation(async (input: SubmitOrQueueInput) => {
    const body = input.body as { slotKey?: string };
    if (input.kind === 'voucher-sign') {
      // The stored PDF is now behind the new signature until it is issued again.
      setForm({ ...current(), signatures: [...current().signatures, sig(body.slotKey ?? '')], pdfCurrent: false });
      return { status: 'sent', data: current() };
    }
    if (input.kind === 'voucher-generate') {
      if (issue) return issue(input);
      setForm({ ...current(), pdfUrl: PDF, pdfCurrent: true });
      return { status: 'sent', data: { pdfUrl: PDF, voucher: current(), final: false } };
    }
    return { status: 'sent', data: current() };
  });
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <VoucherFormEditorPage />
    </QueryClientProvider>,
  );
}

async function signAs(name: string) {
  await screen.findByRole('button', { name: 'Confirm signature' });
  fireEvent.change(screen.getByLabelText('Name in full'), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Draw' }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Confirm signature' }));
  });
}

beforeEach(() => {
  setOnline(true);
  m.get.mockImplementation(async (url: string) => (url.endsWith('/prefill') ? { sections: [] } : current()));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('issue after each signed stage', () => {
  it('online: sign, then issue expecting that slot; the sheet offers the PDF and the customer copy; Continue returns to the open voucher', async () => {
    setForm(voucher());
    serverSigns();
    const { container } = renderPage();
    await signAs('Lim');

    const sheet = await screen.findByRole('dialog', { name: 'Open rental signed' });
    expect(calls().map((c) => c.kind)).toEqual(['voucher-sign', 'voucher-generate']);
    expect(generateCalls()[0].body).toEqual({ awaitSignatures: true, expectSlots: ['open-hirer'] });
    expect(within(sheet).getByRole('button', { name: 'View PDF' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Email' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'WhatsApp' })).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(current().status).toBe('DRAFT');
    expect(container.querySelector('[data-slot="close-hirer"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Confirm signature' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Generate voucher/ })).toBeNull();
  });

  it('online, last stage: the sheet says the voucher is generated and Done goes back to the list', async () => {
    setForm(voucher({ signatures: [sig('open-hirer')], pdfUrl: PDF, pdfCurrent: true }));
    serverSigns(() => {
      setForm({ ...current(), status: 'SIGNED', pdfUrl: PDF, pdfCurrent: true });
      return { status: 'sent', data: { pdfUrl: PDF, voucher: current(), final: true } };
    });
    renderPage();
    await signAs('Lim');

    const sheet = await screen.findByRole('dialog', { name: 'Voucher generated' });
    expect(generateCalls()[0].body).toEqual({ awaitSignatures: true, expectSlots: ['close-hirer'] });
    expect(within(sheet).getByText('VF-000042 is signed and issued.')).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(m.push).toHaveBeenCalledWith('/m/voucher-forms');
  });

  it('offline: the sign is queued and the issue is queued behind it; the sheet says it will sync and offers no Email or WhatsApp', async () => {
    setForm(voucher());
    m.upload.mockResolvedValue({ urls: [], queued: 1, rejected: [] });
    m.submit.mockResolvedValue({ status: 'queued' });
    renderPage();
    await signAs('Lim');

    const sheet = await screen.findByRole('dialog', { name: 'Signed — will sync' });
    const [sign, issue] = calls();
    expect(sign.kind).toBe('voucher-sign');
    expect(issue).toMatchObject({ kind: 'voucher-generate', forceQueue: true, waitsFor: sign.id, conflictOn409: true, body: { awaitSignatures: true, expectSlots: ['open-hirer'] } });
    expect(within(sheet).getByText(/send the customer copy once it has synced/)).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Email' })).toBeNull();
    expect(within(sheet).queryByRole('button', { name: 'WhatsApp' })).toBeNull();
    expect(within(sheet).queryByRole('button', { name: 'View PDF' })).toBeNull();
  });

  it.each([
    ['STAGE_INCOMPLETE', 'Readings are missing for Open rental — open the voucher and complete them.'],
    ['SIGNATURE_MISMATCH', 'A signature image no longer matches what was signed. Ask the office to review this voucher.'],
  ])('a %s refusal shows the server’s message; the signature is kept and Issue PDF is offered', async (code, message) => {
    setForm(voucher());
    serverSigns(() => ({ status: 'conflict', code, message }));
    const { container } = renderPage();
    await signAs('Lim');

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    const openSlot = container.querySelector('[data-slot="open-hirer"]') as HTMLElement;
    await waitFor(() => expect(within(openSlot).getByText('Signed')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Issue PDF' })).toBeInTheDocument();
  });
});

describe('reopening a voucher', () => {
  it('a draft with an issued PDF shows the customer copy and View PDF; the unsigned stage offers a preview', async () => {
    setForm(voucher({ signatures: [sig('open-hirer')], pdfUrl: PDF, pdfCurrent: true }));
    renderPage();
    expect(await screen.findByRole('button', { name: 'Email' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'WhatsApp' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View PDF' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Preview PDF' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Generate voucher/ })).toBeNull();
  });

  it('signatures on the server but no PDF (an earlier issue failed): Issue PDF calls generate once', async () => {
    setForm(voucher({ signatures: [sig('open-hirer')] }));
    serverSigns();
    renderPage();
    const issue = await screen.findByRole('button', { name: 'Issue PDF' });
    await act(async () => {
      fireEvent.click(issue);
    });
    expect(generateCalls()).toHaveLength(1);
    expect(generateCalls()[0].body).toEqual({ awaitSignatures: true, expectSlots: [] });
    expect(await screen.findByRole('button', { name: 'View PDF' })).toBeInTheDocument();
  });

  it('a signed voucher: View PDF, no preview', async () => {
    setForm(voucher({ status: 'SIGNED', signatures: [sig('open-hirer'), sig('close-hirer')], pdfUrl: PDF, pdfCurrent: true }));
    renderPage();
    expect(await screen.findByRole('button', { name: 'View PDF' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Preview PDF' })).toBeNull();
  });
});

describe('preview while the draft save has not reached the server', () => {
  const editOpenRemarks = async () => {
    const open = await waitFor(() => {
      const el = document.querySelector('#voucher-section-open') as HTMLElement | null;
      if (!el) throw new Error('open not rendered yet');
      return el;
    });
    fireEvent.change(within(open).getByRole('textbox', { name: 'Remarks' }), { target: { value: 'Dent on bumper' } });
  };

  it('an edit only saved on the phone: Preview PDF is disabled and says to connect', async () => {
    m.submit.mockResolvedValue({ status: 'queued' });
    setForm(voucher());
    renderPage();
    expect(await screen.findByRole('button', { name: 'Preview PDF' })).toBeEnabled();
    await editOpenRemarks();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Preview PDF' })).toBeDisabled(), { timeout: 2000 });
    expect(screen.getByText('Connect to preview the PDF.')).toBeInTheDocument();
  });

  it('a failed save: Preview PDF is disabled (the save error already says why)', async () => {
    const { MobileApiError } = await import('@/lib/mobile/client');
    m.submit.mockRejectedValue(new MobileApiError('Could not save — server error', 500));
    setForm(voucher());
    renderPage();
    expect(await screen.findByRole('button', { name: 'Preview PDF' })).toBeEnabled();
    await editOpenRemarks();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Preview PDF' })).toBeDisabled(), { timeout: 2000 });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save — server error');
  });
});

describe('never share a PDF missing a stage the customer signed', () => {
  const held = () => {
    expect(screen.queryByRole('button', { name: 'Email' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'WhatsApp' })).toBeNull();
  };

  it('reopened draft with signatures newer than its interim PDF: copy held, Issue PDF offered; once issued the copy actions appear', async () => {
    // Exchange: Check-in's PDF was issued, then Check-out was signed and its issue failed.
    setForm(voucher({ voucherType: 'exchange-passenger', formData: {}, signatures: [sig('cust-in-customer'), sig('cust-out-customer')], pdfUrl: PDF, pdfCurrent: false }));
    serverSigns();
    renderPage();
    const issue = await screen.findByRole('button', { name: 'Issue PDF' });
    expect(screen.getByText('The PDF is behind the latest signature — tap Issue PDF, then send.')).toBeInTheDocument();
    held();
    await act(async () => {
      fireEvent.click(issue);
    });
    expect(generateCalls()).toHaveLength(1);
    expect(await screen.findByRole('button', { name: 'WhatsApp' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Email' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Issue PDF' })).toBeNull();
  });

  it('a payload without pdfCurrent (cached from an older build) does not unlock sharing', async () => {
    setForm(voucher({ signatures: [sig('open-hirer')], pdfUrl: PDF }));
    renderPage();
    expect(await screen.findByRole('button', { name: 'Issue PDF' })).toBeInTheDocument();
    held();
  });

  it('while the after-sign issue is in flight, Email and WhatsApp are held; they appear once it resolves', async () => {
    setForm(voucher({ signatures: [sig('open-hirer')], pdfUrl: PDF, pdfCurrent: true }));
    let release: () => void = () => undefined;
    serverSigns(() => new Promise((resolve) => {
      release = () => {
        setForm({ ...current(), pdfUrl: PDF, pdfCurrent: true });
        resolve({ status: 'sent', data: { pdfUrl: PDF, voucher: current(), final: false } });
      };
    }));
    renderPage();
    expect(await screen.findByRole('button', { name: 'WhatsApp' })).toBeInTheDocument();
    await signAs('Lim');

    expect(await screen.findByText('Updating the PDF with the new signature…')).toBeInTheDocument();
    held();
    await act(async () => {
      release();
    });
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByRole('button', { name: 'WhatsApp' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Email' })).toBeInTheDocument();
  });
});

describe('signatures sit under their own stage', () => {
  const idsInOrder = (container: HTMLElement) =>
    [...container.querySelectorAll('section[id^="voucher-section-"], [data-slot]')].map((el) => el.id.replace('voucher-section-', '') || `sign:${el.getAttribute('data-slot')}`);

  it('exchange form: each signature follows its form, before the next form starts (the other vehicle tab keeps its own)', async () => {
    setForm(voucher({ voucherType: 'exchange-passenger', formData: {}, signatures: [sig('cust-in-customer')] }));
    const { container } = renderPage();
    await screen.findAllByRole('button', { name: 'Confirm signature' });
    expect(idsInOrder(container)).toEqual([
      'details',
      'cust-in', 'sign:cust-in-customer',
      'cust-out', 'sign:cust-out-customer',
      'repl-out', 'repl-in',
    ]);
    fireEvent.click(screen.getByRole('tab', { name: /Replacement vehicle/ }));
    expect(idsInOrder(container)).toEqual([
      'details', 'cust-in', 'cust-out',
      'repl-out', 'sign:repl-out-customer',
      'repl-in', 'sign:repl-in-customer',
    ]);
  });

  it('exchange, job with no replacement vehicle: only the customer car — no Form 2, no vehicle tabs, no replacement signatures', async () => {
    setForm(voucher({ voucherType: 'exchange-commercial', formData: {}, signatures: [sig('cust-in-customer')], noReplacement: true }));
    const { container } = renderPage();
    await screen.findAllByRole('button', { name: 'Confirm signature' });
    expect(idsInOrder(container)).toEqual(['details', 'cust-in', 'sign:cust-in-customer', 'cust-out', 'sign:cust-out-customer']);
    expect(screen.queryByRole('tab', { name: /Replacement vehicle/ })).not.toBeInTheDocument();
  });

  it('rental: the Open signature sits between Open and Close while Open is being signed', async () => {
    setForm(voucher());
    const { container } = renderPage();
    await screen.findByRole('button', { name: 'Confirm signature' });
    expect(idsInOrder(container)).toEqual(['details', 'open', 'sign:open-hirer', 'close']);
  });
});

describe('back to the job it was opened from', () => {
  afterEach(() => {
    m.search = 'id=42';
  });

  it('opened from the job: "Back to job" (and the header arrow) return to that job page as it was left', async () => {
    m.search = 'id=42&from=job';
    setForm(voucher({ jobId: 'job-7' }));
    const length = vi.spyOn(window.history, 'length', 'get').mockReturnValue(3);
    renderPage();
    const [arrow, link] = await screen.findAllByRole('button', { name: 'Back to job' });
    fireEvent.click(link);
    fireEvent.click(arrow);
    expect(m.back).toHaveBeenCalledTimes(2);
    expect(m.push).not.toHaveBeenCalledWith('/m/voucher-forms');
    length.mockRestore();
  });

  it('opened from the job with no page to go back to: opens the job page', async () => {
    m.search = 'id=42&from=job';
    setForm(voucher({ jobId: 'job-7' }));
    const length = vi.spyOn(window.history, 'length', 'get').mockReturnValue(1);
    renderPage();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Back to job' }))[1]);
    expect(m.push).toHaveBeenCalledWith('/m/assignments/detailing?id=job-7');
    length.mockRestore();
  });

  it('opened from a recovery job with no page to go back to: opens the recovery job under the Recovery tab', async () => {
    m.search = 'id=42&from=recovery';
    setForm(voucher({ jobId: 'job-7' }));
    const length = vi.spyOn(window.history, 'length', 'get').mockReturnValue(1);
    renderPage();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Back to job' }))[1]);
    expect(m.push).toHaveBeenCalledWith('/m/recoveries/job?id=job-7');
    length.mockRestore();
  });

  it('opened from the voucher list: no "Back to job"', async () => {
    setForm(voucher({ jobId: 'job-7' }));
    renderPage();
    await screen.findByRole('button', { name: 'Back to vouchers' });
    expect(screen.queryByRole('button', { name: 'Back to job' })).not.toBeInTheDocument();
  });
});

describe('void a voucher started by mistake', () => {
  const voidButton = () => screen.queryByRole('button', { name: 'Void this form' });

  it('offered on a draft with nothing signed', async () => {
    setForm(voucher());
    renderPage();
    await screen.findByRole('button', { name: 'Confirm signature' });
    expect(voidButton()).toBeInTheDocument();
  });

  it('not offered once a stage is signed, a PDF is issued, or the voucher is no longer a draft', async () => {
    setForm(voucher({ signatures: [sig('open-hirer')], pdfUrl: PDF }));
    const first = renderPage();
    await screen.findByRole('button', { name: 'Confirm signature' });
    expect(voidButton()).toBeNull();
    first.unmount();

    setForm(voucher({ status: 'VOID' }));
    renderPage();
    await screen.findByText('Void');
    expect(voidButton()).toBeNull();
  });
});
