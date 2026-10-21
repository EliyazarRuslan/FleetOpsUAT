/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';

const m = vi.hoisted(() => ({ upload: vi.fn(), submit: vi.fn(), ids: [] as string[] }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: m.upload }));
vi.mock('@/lib/offline/submitOrQueue', () => ({ submitOrQueue: m.submit }));
vi.mock('@/lib/mobile/client', () => ({ genId: () => m.ids.shift() ?? 'x', getMobileToken: () => 'tok' }));
vi.mock('@/lib/mobile/sessionOwner', () => ({ ownerScopedKey: (k: string) => `me:${k}` }));

import { generateOrQueue, signVoucherSlot, voucherQueueState } from './voucherOfflineSign';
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
      id: 'me:voucher:42:generate', kind: 'voucher-generate', body: { awaitSignatures: true }, forceQueue: true, waitsFor: 'me:voucher-sign:abc',
    }));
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
      template: getVoucherTemplate('spare-key-undertaking'), form, formData: {}, isDraft: true,
      saving: false, savedFlash: false, onBack: vi.fn(),
    };
    const { rerender } = render(<VoucherEditorHeader {...props} waitingCount={3} />);
    expect(screen.getByText('Waiting to sync (3)')).toBeInTheDocument();
    rerender(<VoucherEditorHeader {...props} waitingCount={0} />);
    expect(screen.queryByText(/Waiting to sync/)).toBeNull();
  });
});
