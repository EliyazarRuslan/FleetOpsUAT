import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  user: vi.fn(),
  owner: vi.fn(),
  addSignature: vi.fn(),
  bytes: vi.fn(),
  findTemplate: vi.fn(),
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.user }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({
  getVoucherFormWithOwner: m.owner,
  addSignature: m.addSignature,
  findTemplate: m.findTemplate,
  SectionLockedError: class extends Error {},
}));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: m.bytes }));

import { findVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { POST } from './route';
import { WalkaroundIncompleteError } from '@/server/vehicleVoucherForms/walkaroundGate';
import { StageIncompleteError } from '@/server/vehicleVoucherForms/stageSignGate';

const CSID = '11111111-1111-4111-8111-111111111111';
const PHOTO = '22222222-2222-4222-8222-222222222222';
// sha256('png')
const PNG_SHA = '8f8cbb7dcf46e0bc7d53265749a6c17d116093a6ba95e442764060c76fd4a86c';
const stageAnswers = (typeId: string, sectionKey: string) => {
  const stage = findVoucherTemplate(typeId)!.sections.find((x) => x.key === sectionKey)!;
  return Object.fromEntries(stage.fields.filter((f) => f.required).map((f) => [`${sectionKey}.${f.key}`, f.kind === 'checkbox' ? true : 'Yes']));
};
// Both rental legs answered (the stage gate itself runs in the store's sign transaction — lockedWrites.test.ts).
const DRAFT = {
  id: 42, voucherType: 'rental-st-passenger', status: 'DRAFT', signatures: [],
  formData: { ...stageAnswers('rental-st-passenger', 'open'), ...stageAnswers('rental-st-passenger', 'close') },
};
const sign = (body: unknown) =>
  POST(
    new NextRequest('http://x/s', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: '42' }) },
  );

beforeEach(() => {
  vi.clearAllMocks();
  m.user.mockResolvedValue({ id: 'mu-1', fullName: 'CCR Tan' });
  m.owner.mockResolvedValue({ form: DRAFT, createdByMobileUser: 'mu-1' });
  m.addSignature.mockResolvedValue(DRAFT);
  m.bytes.mockResolvedValue(Buffer.from('png'));
  m.findTemplate.mockImplementation((id: string) => findVoucherTemplate(id));
});

describe('sign — offline-capable path', () => {
  it('derives the URL from the caller’s deterministic key (never a client URL) and passes clientSignatureId', async () => {
    const res = await sign({ slotKey: 'open-hirer', name: 'Tan', clientSignatureId: CSID, signatureClientPhotoId: PHOTO, url: '/uploads/evil/x.png' });
    expect(res.status).toBe(200);
    const expected = `/uploads/breakdown-photos/unlinked/mu-1/${PHOTO}.png`;
    expect(m.bytes).toHaveBeenCalledWith(expected);
    expect(m.addSignature).toHaveBeenCalledWith(
      42, { slotKey: 'open-hirer', name: 'Tan', url: expected, sha256: PNG_SHA, clientSignatureId: CSID }, { mobileUserId: 'mu-1', name: 'CCR Tan' },
    );
  });

  it('409 SIGNATURE_PENDING while the queued photo has not landed — nothing signed', async () => {
    m.bytes.mockResolvedValueOnce(null);
    const res = await sign({ slotKey: 'open-hirer', name: 'Tan', clientSignatureId: CSID, signatureClientPhotoId: PHOTO });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'SIGNATURE_PENDING' });
    expect(m.addSignature).not.toHaveBeenCalled();
  });

  it('replaying the same sign ×3 yields the same voucher each time (store dedupes on clientSignatureId)', async () => {
    const signed = { ...DRAFT, signatures: [{ slotKey: 'open-hirer', clientSignatureId: CSID }] };
    m.addSignature.mockResolvedValue(signed);
    const bodies = [];
    for (let i = 0; i < 3; i += 1) {
      const res = await sign({ slotKey: 'open-hirer', name: 'Tan', clientSignatureId: CSID, signatureClientPhotoId: PHOTO });
      bodies.push((await res.json()).data);
    }
    expect(bodies).toEqual([signed, signed, signed]);
    expect(m.addSignature.mock.calls.every((c) => c[1].clientSignatureId === CSID)).toBe(true);
  });

  it('live url path records the stored PNG hash and is pending until the bytes land', async () => {
    const own = '/uploads/breakdown-photos/unlinked/mu-1/live.png';
    expect((await sign({ slotKey: 'open-hirer', name: 'Tan', url: own })).status).toBe(200);
    expect(m.addSignature.mock.calls[0][1]).toMatchObject({ url: own, sha256: PNG_SHA });
    m.bytes.mockResolvedValueOnce(null);
    const res = await sign({ slotKey: 'open-hirer', name: 'Tan', url: own });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'SIGNATURE_PENDING' });
  });

  it('400 on a non-uuid clientSignatureId, an unsafe photo id, or neither url nor photo id', async () => {
    expect((await sign({ slotKey: 'a', name: 'b', clientSignatureId: 'nope', signatureClientPhotoId: PHOTO })).status).toBe(400);
    expect((await sign({ slotKey: 'a', name: 'b', signatureClientPhotoId: '../../etc' })).status).toBe(400);
    expect((await sign({ slotKey: 'a', name: 'b' })).status).toBe(400);
  });
});

describe('sign — stage gate (decided inside the sign transaction)', () => {
  const body = { slotKey: 'open-hirer', name: 'Tan', clientSignatureId: CSID, signatureClientPhotoId: PHOTO };

  it('does not judge the answers it read outside the transaction — the store decides on the row it locks', async () => {
    m.owner.mockResolvedValue({ form: { ...DRAFT, formData: {} }, createdByMobileUser: 'mu-1' });
    expect((await sign(body)).status).toBe(200);
    expect(m.addSignature).toHaveBeenCalledTimes(1);
  });

  it('409 STAGE_INCOMPLETE with the gate message and the section that holds it', async () => {
    m.addSignature.mockRejectedValueOnce(new StageIncompleteError('details', '2 answers still needed in Details: Hirer, Vehicle reg no.'));
    const res = await sign(body);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false, error: '2 answers still needed in Details: Hirer, Vehicle reg no.', code: 'STAGE_INCOMPLETE', sectionKey: 'details',
    });
  });

  it('409 STAGE_INCOMPLETE when the readings are missing', async () => {
    m.addSignature.mockRejectedValueOnce(new StageIncompleteError('open', 'Readings still needed in Open rental: odometer and fuel or EV level.'));
    const res = await sign(body);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'STAGE_INCOMPLETE', sectionKey: 'open', error: 'Readings still needed in Open rental: odometer and fuel or EV level.' });
  });
});

describe('sign — walk-around set (damage billing)', () => {
  it('409 WALKAROUND_INCOMPLETE with the missing angles and the leg', async () => {
    m.addSignature.mockRejectedValueOnce(new WalkaroundIncompleteError('close', ['INTERIOR', 'BOOT']));
    const res = await sign({ slotKey: 'close-hirer', name: 'Tan', clientSignatureId: CSID, signatureClientPhotoId: PHOTO });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false, error: 'Walk-around photos missing: Interior cabin and Boot / cargo',
      code: 'WALKAROUND_INCOMPLETE', sectionKey: 'close', missing: ['INTERIOR', 'BOOT'],
    });
  });
});

describe('sign — a voucher saved on an old form', () => {
  it('409 FORM_RETIRED, nothing signed', async () => {
    m.owner.mockResolvedValue({ form: { ...DRAFT, voucherType: 'ccr-st-rental-commercial' }, createdByMobileUser: 'mu-1' });
    const res = await sign({ slotKey: 'open-hirer', name: 'Tan', clientSignatureId: CSID, signatureClientPhotoId: PHOTO });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'FORM_RETIRED', error: "This voucher was started on an old form and can't be continued. Start a new one." });
    expect(m.addSignature).not.toHaveBeenCalled();
  });
});
