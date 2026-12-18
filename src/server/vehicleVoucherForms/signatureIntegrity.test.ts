import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ query: vi.fn(), read: vi.fn() }));
vi.mock('@/lib/db', () => ({
  getReadPool: async () => ({ request: () => ({ input() { return this; }, query: m.query }) }),
  sql: { NVarChar: () => 'nvarchar' },
}));
vi.mock('@/server/sharepoint/store', () => ({ readUploadByAppUrl: m.read }));

import {
  mayBeSignatureUrl, sha256Hex, signatureOverwriteVerdict, verifyingSignatureLoader,
} from './signatureIntegrity';

const SIG_URL = '/uploads/breakdown-photos/unlinked/mu-1/p1.png';
const signed = Buffer.from('signed-png');
const swapped = Buffer.from('swapped-png');

beforeEach(() => vi.clearAllMocks());

describe('sha256Hex', () => {
  it('is the lowercase hex sha-256 of the bytes', () => {
    expect(sha256Hex(Buffer.from('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('verifyingSignatureLoader', () => {
  const sigs = [
    { slotKey: 'open-hirer', name: 'Tan', url: SIG_URL, signedAt: 'x', sha256: sha256Hex(signed) },
    { slotKey: 'legacy', name: 'Lee', url: '/uploads/old.png', signedAt: 'x' },
  ];

  it('passes the signed bytes through and records nothing', async () => {
    const v = verifyingSignatureLoader(sigs, async () => signed);
    expect(await v.loader(SIG_URL)).toBe(signed);
    expect(v.mismatches()).toEqual([]);
  });

  it('refuses swapped bytes (null — never printed) and records the slot', async () => {
    const v = verifyingSignatureLoader(sigs, async () => swapped);
    expect(await v.loader(SIG_URL)).toBeNull();
    expect(v.mismatches()).toEqual(['open-hirer']);
  });

  it('leaves legacy signatures (no hash) and non-signature urls alone', async () => {
    const v = verifyingSignatureLoader(sigs, async () => swapped);
    expect(await v.loader('/uploads/old.png')).toBe(swapped);
    expect(await v.loader('/uploads/job/photo.jpg')).toBe(swapped);
    expect(v.mismatches()).toEqual([]);
  });
});

describe('mayBeSignatureUrl', () => {
  it('matches only owner-scoped PNGs in the signature bucket', () => {
    expect(mayBeSignatureUrl(SIG_URL)).toBe(true);
    expect(mayBeSignatureUrl('/uploads/breakdown-photos/unlinked/mu-1/p1.jpg')).toBe(false);
    expect(mayBeSignatureUrl('/uploads/breakdown-photos/r-9/mu-1/p1.png')).toBe(false);
  });
});

describe('signatureOverwriteVerdict', () => {
  it('write — the key is not referenced by any signature', async () => {
    m.query.mockResolvedValue({ recordset: [] });
    expect(await signatureOverwriteVerdict(SIG_URL, swapped)).toBe('write');
    expect(m.read).not.toHaveBeenCalled();
  });

  it('unchanged — an offline replay of the same bytes', async () => {
    m.query.mockResolvedValue({ recordset: [{ hit: 1 }] });
    m.read.mockResolvedValue({ buffer: Buffer.from(signed), contentType: 'image/png' });
    expect(await signatureOverwriteVerdict(SIG_URL, signed)).toBe('unchanged');
  });

  it('refuse — different bytes over a referenced signature', async () => {
    m.query.mockResolvedValue({ recordset: [{ hit: 1 }] });
    m.read.mockResolvedValue({ buffer: signed, contentType: 'image/png' });
    expect(await signatureOverwriteVerdict(SIG_URL, swapped)).toBe('refuse');
  });

  it('write — referenced but never landed (sign queued ahead of its photo)', async () => {
    m.query.mockResolvedValue({ recordset: [{ hit: 1 }] });
    m.read.mockResolvedValue(null);
    expect(await signatureOverwriteVerdict(SIG_URL, signed)).toBe('write');
  });

  it('skips the lookup entirely for non-signature keys', async () => {
    expect(await signatureOverwriteVerdict('/uploads/breakdown-photos/unlinked/mu-1/p1.jpg', swapped)).toBe('write');
    expect(m.query).not.toHaveBeenCalled();
  });
});

describe('signatureOverwriteVerdict — accident statement signatures', () => {
  it('refuses different bytes over a key an accident statement signature references', async () => {
    m.query.mockImplementation(async (q: string) => ({ recordset: q.includes('fc_accident_reports') ? [{ hit: 1 }] : [] }));
    m.read.mockResolvedValue({ buffer: signed, contentType: 'image/png' });
    expect(await signatureOverwriteVerdict(SIG_URL, swapped)).toBe('refuse');
    const accidentSql = m.query.mock.calls.map((c) => c[0] as string).find((q) => q.includes('fc_accident_reports'));
    expect(accidentSql).toContain("OBJECT_ID('fc_accident_reports') IS NOT NULL");
  });

  it('a missing accident table (IF skipped → no recordset) reads as not referenced', async () => {
    m.query.mockImplementation(async (q: string) => (q.includes('fc_accident_reports') ? {} : { recordset: [] }));
    expect(await signatureOverwriteVerdict(SIG_URL, swapped)).toBe('write');
  });
});

describe('signatureOverwriteVerdict — rental agreement signatures', () => {
  it('protects an agreement-only signature and permits an identical replay', async () => {
    m.query.mockImplementation(async (q: string) => ({
      recordset: q.includes('fc_job_agreement_signings') ? [{ hit: 1 }] : [],
    }));
    m.read.mockResolvedValue({ buffer: signed, contentType: 'image/png' });

    expect(await signatureOverwriteVerdict(SIG_URL, swapped)).toBe('refuse');
    expect(await signatureOverwriteVerdict(SIG_URL, signed)).toBe('unchanged');
    expect(m.query).toHaveBeenCalledWith(expect.stringMatching(
      /IF OBJECT_ID\('fc_job_agreement_signings'\) IS NOT NULL\s+SELECT TOP 1 1 AS hit FROM fc_job_agreement_signings WHERE signature_url = @url/,
    ));
  });

  it('permits writes when the signing table is absent and no other signature references the key', async () => {
    m.query.mockImplementation(async (q: string) => (q.includes('fc_job_agreement_signings') ? {} : { recordset: [] }));
    expect(await signatureOverwriteVerdict(SIG_URL, swapped)).toBe('write');
    expect(m.read).not.toHaveBeenCalled();
  });
});
