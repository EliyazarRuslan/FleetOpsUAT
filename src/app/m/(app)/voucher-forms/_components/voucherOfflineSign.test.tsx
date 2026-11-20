/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';

const m = vi.hoisted(() => ({ upload: vi.fn(), submit: vi.fn(), ids: [] as string[], listQueued: vi.fn(async (): Promise<unknown[]> => []) }));
vi.mock('@/lib/offline/queue', async (orig) => ({ ...(await orig<object>()), listQueued: m.listQueued }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: m.upload }));
vi.mock('@/lib/offline/submitOrQueue', () => ({ submitOrQueue: m.submit }));
vi.mock('@/lib/mobile/client', async (orig) => ({ ...(await orig<object>()), genId: () => m.ids.shift() ?? 'x', getMobileToken: () => 'tok' }));
vi.mock('@/lib/mobile/sessionOwner', () => ({ ownerScopedKey: (k: string) => `me:${k}` }));

import { MobileApiError } from '@/lib/mobile/client';
import { conditionPhotoPredecessor, generateOrQueue, newestQueuedConditionPhoto, newestQueuedWalkaround, signVoucherSlot, STAGE_INCOMPLETE_SIGN_MESSAGE, walkaroundPredecessor, voucherQueueState, WALKAROUND_INCOMPLETE_SIGN_MESSAGE } from './voucherOfflineSign';
import SignatureSlotCard from './SignatureSlotCard';
import VoucherEditorHeader from './VoucherEditorHeader';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';

const CSID = '11111111-1111-4111-8111-111111111111';
const PNG = '22222222-2222-4222-8222-222222222222';
const blob = new Blob(['png'], { type: 'image/png' });

beforeEach(() => {
  vi.clearAllMocks();
  m.ids = [CSID, PNG];
});
afterEach(cleanup);

describe('signVoucherSlot', () => {
  it('offline: PNG queued under the minted id; the sign is force-queued behind it (waitsFor), conflictOn409', async () => {
    m.upload.mockResolvedValue({ urls: [], queued: 1, rejected: [] });
    m.submit.mockResolvedValue({ status: 'queued' });
    const r = await signVoucherSlot({ voucherId: '42', slotKey: 'open-hirer', name: 'Tan', blob });
    expect(r).toEqual({ status: 'queued', queueId: `me:voucher-sign:${CSID}` });
    expect(m.upload.mock.calls[0][3]).toEqual({ clientPhotoIds: [PNG] });
    expect(m.submit).toHaveBeenCalledWith(expect.objectContaining({
      id: `me:voucher-sign:${CSID}`, url: '/api/mobile/voucher-forms/42/sign', kind: 'voucher-sign',
      conflictOn409: true, forceQueue: true, waitsFor: PNG,
      body: { slotKey: 'open-hirer', name: 'Tan', clientSignatureId: CSID, signatureClientPhotoId: PNG },
    }));
  });

  it('online: sends live with the URL and photo id, no waitsFor', async () => {
    m.upload.mockResolvedValue({ urls: [`/uploads/breakdown-photos/unlinked/me/${PNG}.png`], queued: 0, rejected: [] });
    m.submit.mockResolvedValue({ status: 'sent', data: { id: 42 } });
    expect(await signVoucherSlot({ voucherId: '42', slotKey: 'open-hirer', name: 'Tan', blob })).toEqual({ status: 'signed', voucher: { id: 42 } });
    const input = m.submit.mock.calls[0][0];
    expect(input.forceQueue).toBeUndefined();
    expect(input.waitsFor).toBeUndefined();
    expect(input.body.url).toMatch(/\.png$/);
  });

  it('live SIGNATURE_PENDING (image not readable yet) re-queues the same sign', async () => {
    m.upload.mockResolvedValue({ urls: ['/uploads/x.png'], queued: 0, rejected: [] });
    m.submit.mockResolvedValueOnce({ status: 'conflict', code: 'SIGNATURE_PENDING' }).mockResolvedValueOnce({ status: 'queued' });
    expect((await signVoucherSlot({ voucherId: '42', slotKey: 'a', name: 'b', blob })).status).toBe('queued');
    expect(m.submit.mock.calls[1][0]).toMatchObject({ id: m.submit.mock.calls[0][0].id, forceQueue: true });
  });

  describe('walk-around set (damage billing)', () => {
    const shot = (id: string, createdAt: number, over: Partial<QueuedItem> = {}): QueuedItem => ({
      id, url: '/api/mobile/photos', method: 'POST', kind: 'mobile-photo', createdAt,
      body: { blob, fields: { category: 'vehicle-condition', kind: 'WALKAROUND', angle: 'FRONT' } }, ...over,
    });
    const live = () => {
      m.upload.mockResolvedValue({ urls: ['/uploads/x.png'], queued: 0, rejected: [] });
      m.submit.mockResolvedValue({ status: 'queued' });
    };
    afterEach(() => vi.unstubAllEnvs());

    it('picks the newest walk-around shot still queued (not set aside, not a mark photo)', () => {
      const mark = shot('mk', 9, { body: { blob, fields: { category: 'vehicle-condition', kind: 'MARK' } } });
      expect(newestQueuedWalkaround([shot('w1', 1), shot('w2', 3), shot('w3', 5, { failed: true }), mark])).toBe('w2');
      expect(newestQueuedWalkaround([mark])).toBeNull();
    });

    it('PNG live but walk-around shots still queued → the sign is queued behind the newest one', async () => {
      vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true');
      live();
      m.listQueued.mockResolvedValueOnce([shot('w1', 1), shot('w2', 2)]);
      expect((await signVoucherSlot({ voucherId: '42', slotKey: 'close-hirer', name: 'Tan', blob })).status).toBe('queued');
      expect(m.submit.mock.calls[0][0]).toMatchObject({ forceQueue: true, waitsFor: 'w2' });
    });

    it('a live 409 WALKAROUND_INCOMPLETE explains what to do', async () => {
      vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true');
      live();
      m.submit.mockResolvedValueOnce({ status: 'conflict', code: 'WALKAROUND_INCOMPLETE' });
      await expect(signVoucherSlot({ voucherId: '42', slotKey: 'close-hirer', name: 'Tan', blob })).rejects.toThrow(WALKAROUND_INCOMPLETE_SIGN_MESSAGE);
    });

    it('flag off: the queue is not read and a live sign stays live', async () => {
      live();
      m.submit.mockResolvedValue({ status: 'sent', data: { id: 42 } });
      await signVoucherSlot({ voucherId: '42', slotKey: 'close-hirer', name: 'Tan', blob });
      expect(m.listQueued).not.toHaveBeenCalled();
      expect(m.submit.mock.calls[0][0].waitsFor).toBeUndefined();
    });
  });

  describe('pre-open: every queued condition photo goes up before the sign', () => {
    const photo = (id: string, createdAt: number, kind: string, over: Partial<QueuedItem> = {}): QueuedItem => ({
      id, url: '/api/mobile/photos', method: 'POST', kind: 'mobile-photo', createdAt,
      body: { blob, fields: { category: 'vehicle-condition', conditionId: 'c1', kind, ...(kind === 'WALKAROUND' ? { angle: 'FRONT' } : {}) } }, ...over,
    });
    const other = (id: string, createdAt: number): QueuedItem => ({
      id, url: '/api/mobile/photos', method: 'POST', kind: 'mobile-photo', createdAt, body: { blob, fields: { category: 'breakdown' } },
    });
    const queue = () => [photo('w1', 1, 'WALKAROUND'), photo('mk', 4, 'MARK'), photo('it', 6, 'OTHER', { failed: true }), other('bd', 9)];
    const live = () => {
      m.upload.mockResolvedValue({ urls: ['/uploads/x.png'], queued: 0, rejected: [] });
      m.submit.mockResolvedValue({ status: 'queued' });
    };
    afterEach(() => vi.unstubAllEnvs());

    it('picks the newest condition photo of any kind (not set aside, not another category)', () => {
      expect(newestQueuedConditionPhoto(queue())).toBe('mk');
      expect(newestQueuedConditionPhoto([other('bd', 1)])).toBeNull();
    });

    it('a pre-open sign waits for the newest mark / item photo, not only walk-around shots', async () => {
      vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
      live();
      m.listQueued.mockResolvedValueOnce(queue());
      const r = await signVoucherSlot({ voucherId: '42', slotKey: 'preopen-staff', name: 'Tan', blob, voucherType: 'pre-open-check' });
      expect(r.status).toBe('queued');
      expect(m.submit.mock.calls[0][0]).toMatchObject({ forceQueue: true, waitsFor: 'mk' });
    });

    it('scoped to the voucher\'s conditions: another voucher\'s queued photo never qualifies', () => {
      const foreign = photo('fx', 20, 'MARK', { body: { blob, fields: { category: 'vehicle-condition', conditionId: 'c-other', kind: 'MARK' } } });
      expect(newestQueuedConditionPhoto([...queue(), foreign], ['c1'])).toBe('mk');
      expect(newestQueuedConditionPhoto([foreign], ['c1'])).toBeNull();
      expect(newestQueuedConditionPhoto([...queue(), foreign])).toBe('fx');
    });

    it('a pre-open sign is sent live when only another voucher\'s condition photo is queued', async () => {
      vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
      live();
      m.submit.mockResolvedValue({ status: 'sent', data: { id: 42 } });
      const foreign = photo('fx', 20, 'MARK', { body: { blob, fields: { category: 'vehicle-condition', conditionId: 'c-other', kind: 'MARK' } } });
      m.listQueued.mockResolvedValueOnce([foreign]);
      const r = await signVoucherSlot({ voucherId: '42', slotKey: 'preopen-staff', name: 'Tan', blob, voucherType: 'pre-open-check', conditionIds: ['c1'] });
      expect(r.status).toBe('signed');
      expect(m.submit.mock.calls[0][0].waitsFor).toBeUndefined();
      expect(m.submit.mock.calls[0][0].forceQueue).toBeUndefined();
    });

    it('a scoped pre-open sign still waits for its own newest photo, ignoring a newer foreign one', async () => {
      vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
      live();
      const foreign = photo('fx', 20, 'MARK', { body: { blob, fields: { category: 'vehicle-condition', conditionId: 'c-other', kind: 'MARK' } } });
      m.listQueued.mockResolvedValueOnce([...queue(), foreign]);
      await signVoucherSlot({ voucherId: '42', slotKey: 'preopen-staff', name: 'Tan', blob, voucherType: 'pre-open-check', conditionIds: ['c1'] });
      expect(m.submit.mock.calls[0][0]).toMatchObject({ forceQueue: true, waitsFor: 'mk' });
    });

    it('other templates keep the walk-around-only predecessor (pre-open flag on)', async () => {
      vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'true');
      live();
      m.listQueued.mockResolvedValueOnce(queue());
      await signVoucherSlot({ voucherId: '42', slotKey: 'close-hirer', name: 'Tan', blob, voucherType: 'rental-st-passenger' });
      expect(m.submit.mock.calls[0][0]).toMatchObject({ forceQueue: true, waitsFor: 'w1' });
    });

    it('damage billing on, pre-open off: a pre-open voucher keeps the walk-around-only predecessor', async () => {
      vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'true');
      m.listQueued.mockResolvedValueOnce(queue());
      expect(await conditionPhotoPredecessor('pre-open-check')).toBe('w1');
    });

    it('all flags off: the queue is never read, even for a pre-open voucher', async () => {
      live();
      m.submit.mockResolvedValue({ status: 'sent', data: { id: 42 } });
      await signVoucherSlot({ voucherId: '42', slotKey: 'preopen-staff', name: 'Tan', blob, voucherType: 'pre-open-check' });
      expect(m.listQueued).not.toHaveBeenCalled();
      expect(m.submit.mock.calls[0][0].waitsFor).toBeUndefined();
    });

    it('walkaroundPredecessor stays as an alias', () => {
      expect(walkaroundPredecessor).toBe(conditionPhotoPredecessor);
    });
  });

  it('a live 409 STAGE_INCOMPLETE surfaces the server gate text, not "changed elsewhere"', async () => {
    m.upload.mockResolvedValue({ urls: ['/uploads/x.png'], queued: 0, rejected: [] });
    m.submit.mockResolvedValue({ status: 'conflict', code: 'STAGE_INCOMPLETE', message: '3 answers still needed in Open rental: A, B, C' });
    await expect(signVoucherSlot({ voucherId: '42', slotKey: 'open-hirer', name: 'Tan', blob })).rejects.toThrow('3 answers still needed in Open rental: A, B, C');
  });

  it('a live 409 STAGE_INCOMPLETE without a message falls back to the fixed wording', async () => {
    m.upload.mockResolvedValue({ urls: ['/uploads/x.png'], queued: 0, rejected: [] });
    m.submit.mockResolvedValue({ status: 'conflict', code: 'STAGE_INCOMPLETE' });
    await expect(signVoucherSlot({ voucherId: '42', slotKey: 'open-hirer', name: 'Tan', blob })).rejects.toThrow(STAGE_INCOMPLETE_SIGN_MESSAGE);
  });

  it('a PNG that could not even be parked fails the sign', async () => {
    m.upload.mockResolvedValue({ urls: [], queued: 0, rejected: [{ status: 0 }] });
    await expect(signVoucherSlot({ voucherId: '42', slotKey: 'a', name: 'b', blob })).rejects.toThrow(/sign again/);
    expect(m.submit).not.toHaveBeenCalled();
  });
});

describe('generateOrQueue', () => {
  it('queues behind the last pending sign with awaitSignatures', async () => {
    m.submit.mockResolvedValue({ status: 'queued' });
    expect(await generateOrQueue('42', 'me:voucher-sign:abc')).toEqual({ status: 'queued' });
    expect(m.submit).toHaveBeenCalledWith(expect.objectContaining({
      id: 'me:voucher:42:generate', kind: 'voucher-generate', body: { awaitSignatures: true, expectSlots: [] }, forceQueue: true, waitsFor: 'me:voucher-sign:abc',
    }));
  });

  it('after a sign: expects the slots just signed, so a queued issue waits behind that sign', async () => {
    m.submit.mockResolvedValue({ status: 'queued' });
    await generateOrQueue('42', 'me:voucher-sign:abc', ['open-hirer']);
    expect(m.submit).toHaveBeenCalledWith(expect.objectContaining({
      body: { awaitSignatures: true, expectSlots: ['open-hirer'] }, forceQueue: true, waitsFor: 'me:voucher-sign:abc', conflictOn409: true,
    }));
  });

  it('online: issues live and reports whether the voucher is now final', async () => {
    m.submit.mockResolvedValue({ status: 'sent', data: { pdfUrl: '/uploads/voucher-forms/42/a.pdf', final: false, voucher: { id: 42 } } });
    expect(await generateOrQueue('42', null, ['open-hirer'])).toEqual({ status: 'generated', pdfUrl: '/uploads/voucher-forms/42/a.pdf', final: false });
    const input = m.submit.mock.calls[0][0];
    expect(input.forceQueue).toBeUndefined();
    expect(input.body).toEqual({ awaitSignatures: true, expectSlots: ['open-hirer'] });
  });

  it('a live SIGNATURE_PENDING (the sign not readable yet) queues the issue instead of failing', async () => {
    m.submit.mockResolvedValueOnce({ status: 'conflict', code: 'SIGNATURE_PENDING', message: 'Waiting for signatures to sync' }).mockResolvedValueOnce({ status: 'queued' });
    expect(await generateOrQueue('42', null, ['open-hirer'])).toEqual({ status: 'queued' });
    expect(m.submit.mock.calls[1][0]).toMatchObject({ id: 'me:voucher:42:generate', forceQueue: true, body: { awaitSignatures: true, expectSlots: ['open-hirer'] } });
  });

  it('opts into conflictOn409 so a queued issue refused later is set aside on /m/sync, not dropped as sent', async () => {
    m.submit.mockResolvedValue({ status: 'queued' });
    await generateOrQueue('42', null);
    expect(m.submit).toHaveBeenCalledWith(expect.objectContaining({ kind: 'voucher-generate', conflictOn409: true }));
  });

  it('a live refusal surfaces the server\'s words instead of pretending the issue was queued', async () => {
    m.submit.mockResolvedValue({ status: 'conflict', code: 'STAGE_INCOMPLETE', message: 'Readings are missing for Close rental — open the voucher and complete them.' });
    const err = await generateOrQueue('42', null).catch((e: unknown) => e);
    // The editor shows a MobileApiError's message (as for a live 409 before the item opted in).
    expect(err).toBeInstanceOf(MobileApiError);
    expect(err).toMatchObject({ status: 409, code: 'STAGE_INCOMPLETE', message: 'Readings are missing for Close rental — open the voucher and complete them.' });
    m.submit.mockResolvedValue({ status: 'conflict' });
    await expect(generateOrQueue('42', null)).rejects.toThrow(/changed elsewhere/);
  });
});

describe('voucherQueueState', () => {
  const q = (over: Partial<QueuedItem>): QueuedItem => ({ id: 'i', url: '/x', method: 'POST', body: {}, kind: 'k', createdAt: 1, ...over });
  it('pending signs by slot, their PNGs and the generate count as waiting; set-aside signs are not pending', () => {
    const items = [
      q({ id: 'png', url: '/api/mobile/photos', kind: 'mobile-photo' }),
      q({ id: 's1', url: '/api/mobile/voucher-forms/42/sign', kind: 'voucher-sign', waitsFor: 'png', createdAt: 2, body: { slotKey: 'open-hirer', name: 'Tan' } }),
      q({ id: 's2', url: '/api/mobile/voucher-forms/42/sign', kind: 'voucher-sign', failed: true, body: { slotKey: 'open-ccr', name: 'Me' } }),
      q({ id: 'g', url: '/api/mobile/voucher-forms/42/generate', kind: 'voucher-generate', createdAt: 3 }),
      q({ id: 'other', url: '/api/mobile/voucher-forms/420/sign', kind: 'voucher-sign', body: { slotKey: 'x' } }),
    ];
    expect(voucherQueueState(items, 42)).toEqual({
      pendingSignatures: { 'open-hirer': 'Tan' }, lastSignQueueId: 's1', generateQueued: true, waiting: 4,
    });
  });
});

describe('SignatureSlotCard — pending', () => {
  it('shows "Signed — will sync" with a pending badge and no pad', () => {
    render(
      <SignatureSlotCard
        slot={{ key: 'open-hirer', label: 'Hirer', signer: 'CUSTOMER', required: true }}
        signature={{ slotKey: 'open-hirer', name: 'Tan', url: '', signedAt: '' }}
        pending
        onConfirm={vi.fn()}
      />,
    );
    expect(screen.getByText('Will sync')).toBeInTheDocument();
    expect(screen.getByText('Signed — will sync.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm signature' })).toBeNull();
  });
});

describe('VoucherEditorHeader — waiting to sync', () => {
  it('shows "Waiting to sync (n)" while this voucher has queued writes', () => {
    const form = { id: 42, voucherNo: 'VF-000042', signatures: [], formData: {} } as unknown as VehicleVoucherForm;
    const props = {
      template: getVoucherTemplate('rental-st-passenger'), form, formData: {}, isDraft: true,
      saving: false, savedFlash: false, onBack: vi.fn(),
    };
    const { rerender } = render(<VoucherEditorHeader {...props} waitingCount={3} />);
    expect(screen.getByText('Waiting to sync (3)')).toBeInTheDocument();
    rerender(<VoucherEditorHeader {...props} waitingCount={0} />);
    expect(screen.queryByText(/Waiting to sync/)).toBeNull();
  });
});
