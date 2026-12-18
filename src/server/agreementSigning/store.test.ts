import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { sql } from '@/lib/db';
import {
  cancelPlacing, clampSignedAt, confirmPlacement, createPlacing, getActiveForJob, getById,
  getHistoryForJob, recordSent, recordSign, recordUnable, replaceSigning, setStampResult, voidSigning,
} from './store';
import type { SigningStatus } from './types';

const actor = 'staff';
const placing = {
  jobId: 'job', originalPhotoId: 'photo', originalUrl: '/uploads/doc.pdf',
  originalSha256: 'a'.repeat(64), filename: "test's.pdf", pageCount: 2, createdBy: actor,
};
const placement = { signPage: 2, box: { x: 318.25, y: 570, w: 166, h: 110 } };
const mobile = {
  signingId: 'doc', originalSha256: placing.originalSha256,
  witness: { mobileUserId: 'mobile1', name: 'Witness' },
};
const sign = {
  ...mobile, clientSignId: 'request', signatureUrl: '/uploads/sign.png', signatureSha256: 'b'.repeat(64),
  signer: { name: 'Test', designation: '', nric: { last4: '123A' } }, signedAtDevice: new Date(0),
};
const unable = { ...mobile, clientId: 'request', reason: 'other' as const, note: 'Reason' };
const stamped = {
  ok: true as const, signedPhotoId: 'copy', signedUrl: '/uploads/copy.pdf', signedSha256: 'c'.repeat(64),
};
function row(status: SigningStatus) {
  return {
    id: 'doc', jobId: 'job', originalSha256: placing.originalSha256, pageCount: 2,
    status, clientSignId: null, stampStatus: status === 'signed' ? 'pending' : null,
  };
}

type Statement = { sql: string; inputs: Record<string, unknown>; inTransaction: boolean };
function mockPool(...responses: (object[] | Error)[]) {
  const statements: Statement[] = [];
  function request(inTransaction: boolean) {
    const inputs: Record<string, unknown> = {};
    return {
      input(name: string, ...args: unknown[]) {
        inputs[name] = args.at(-1);
        return this;
      },
      async query(sql: string) {
        statements.push({ sql, inputs, inTransaction });
        const result = responses.shift();
        if (result instanceof Error) throw result;
        return { recordset: result ?? [], rowsAffected: [1] };
      },
    };
  }
  const tx = {
    begin: vi.fn(async () => {}), commit: vi.fn(async () => {}), rollback: vi.fn(async () => {}),
    request: () => request(true),
  };
  const pool = { transaction: () => tx, request: () => request(false) } as unknown as sql.ConnectionPool;
  return { pool, tx, statements };
}

function expectEvents(db: ReturnType<typeof mockPool>, ...events: string[]) {
  expect(db.tx.begin).toHaveBeenCalledOnce();
  expect(db.tx.commit).toHaveBeenCalledOnce();
  expect(db.tx.rollback).not.toHaveBeenCalled();
  for (const s of db.statements) {
    expect(s.inTransaction).toBe(true);
    if (/^\s*SELECT/i.test(s.sql)) expect(s.sql).toMatch(/UPDLOCK,\s*ROWLOCK/i);
    for (const match of s.sql.matchAll(/@(\w+)/g)) expect(s.inputs).toHaveProperty(match[1]);
  }
  const logged = db.statements.filter(s => /INSERT INTO fc_job_agreement_signing_events/i.test(s.sql));
  expect(logged.map(s => s.inputs.event)).toEqual(events);
}

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe('office transitions', () => {
  it('creates placing with bound document values and a matching event', async () => {
    const db = mockPool([row('placing')]);
    expect(await createPlacing(db.pool, placing)).toEqual(row('placing'));
    const [insert, event] = db.statements;
    expect(insert.sql).toMatch(/INSERT INTO fc_job_agreement_signings/i);
    expect(insert.sql).not.toContain(placing.filename);
    expect(insert.inputs).toMatchObject(placing);
    expect(event.inputs).toMatchObject({ actor, signingId: insert.inputs.id });
    expectEvents(db, 'placing');
  });

  it('stores lowercase original hashes', async () => {
    const db = mockPool([row('placing')]);
    await createPlacing(db.pool, { ...placing, originalSha256: placing.originalSha256.toUpperCase() });
    expect(db.statements[0].inputs.originalSha256).toBe(placing.originalSha256);
  });

  it.each([
    { number: 2601 }, { number: 2627 },
    { originalError: { info: { number: 2601 } } }, { originalError: { info: { number: 2627 } } },
  ])('maps SQL duplicate %j and rolls back', async error => {
    const db = mockPool(Object.assign(new Error('duplicate'), error));
    await expect(createPlacing(db.pool, placing)).rejects.toMatchObject({ code: 'AGREEMENT_SIGN_ACTIVE_EXISTS', status: 409 });
    expect(db.tx.rollback).toHaveBeenCalledOnce();
  });

  it('stores the one-based page and decimal coordinates', async () => {
    const db = mockPool([row('placing')], [row('awaiting')]);
    await confirmPlacement(db.pool, 'doc', placement, actor);
    expect(db.statements[1].inputs).toMatchObject({ signPage: 2, ...placement.box, status: 'awaiting' });
    expectEvents(db, 'awaiting');
  });

  it('deletes only the placing row, retaining its cancelled event', async () => {
    const db = mockPool([row('placing')]);
    await cancelPlacing(db.pool, 'doc', actor);
    expect(db.statements[1].sql).toMatch(/DELETE FROM fc_job_agreement_signings WHERE id = @id/i);
    expectEvents(db, 'cancelled');
  });

  it('releases the unique slot before inserting the linked replacement', async () => {
    const db = mockPool([row('awaiting')], [row('replaced')], [], [row('placing')]);
    await replaceSigning(db.pool, 'doc', placing, actor);
    const [, update, , insert] = db.statements;
    expect(update.sql).toMatch(/replaced_by_id = @replacedById/);
    expect(update.inputs).toMatchObject({ status: 'replaced', replacedById: insert.inputs.id });
    expect(insert.sql).toMatch(/INSERT INTO fc_job_agreement_signings/i);
    expectEvents(db, 'replaced', 'placing');
  });

  it.each(['unable', 'signed'] as const)('voids %s with actor and reason', async status => {
    const db = mockPool([row(status)], [row('voided')]);
    await voidSigning(db.pool, 'doc', 'Wrong file', actor);
    expect(db.statements[1].inputs).toMatchObject({ reason: 'Wrong file', actor, status: 'voided' });
    expectEvents(db, 'voided');
  });

  it('rolls back the change when the event fails', async () => {
    const failure = new Error('event unavailable');
    const db = mockPool([row('placing')], [], failure);
    await expect(cancelPlacing(db.pool, 'doc', actor)).rejects.toBe(failure);
    expect(db.tx.rollback).toHaveBeenCalledOnce();
    expect(db.tx.commit).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/^\[agreement-signing\]/), failure);
  });
});

describe('mobile transitions', () => {
  it('records the signature, clamped time, witness and pending stamp', async () => {
    const db = mockPool([row('awaiting')], [row('signed')]);
    expect(await recordSign(db.pool, sign)).toEqual({ replay: false, row: row('signed') });
    const [, update, event] = db.statements;
    expect(update.inputs).toMatchObject({
      status: 'signed', stampStatus: 'pending', clientSignId: 'request', name: 'Test',
      nricLast4: '123A', noNric: false, idNote: null, signatureUrl: sign.signatureUrl,
      signatureSha256: sign.signatureSha256, witnessMobileUserId: 'mobile1', witnessName: 'Witness',
      signedAtDevice: expect.any(Date), receivedAt: expect.any(Date),
    });
    expect(update.inputs.signedAtDevice).toEqual(update.inputs.receivedAt);
    expect(event.inputs.actor).toBe('mobile1');
    expectEvents(db, 'signed');
  });

  it('keeps an in-window device time', async () => {
    const db = mockPool([row('awaiting')], [row('signed')]);
    const signedAtDevice = new Date(Date.now() - 60_000);
    await recordSign(db.pool, { ...sign, signedAtDevice });
    expect(db.statements[1].inputs.signedAtDevice).toEqual(signedAtDevice);
  });

  it('stores lowercase signature hashes', async () => {
    const db = mockPool([row('awaiting')], [row('signed')]);
    await recordSign(db.pool, { ...sign, signatureSha256: sign.signatureSha256.toUpperCase() });
    expect(db.statements[1].inputs.signatureSha256).toBe(sign.signatureSha256);
  });

  it('accepts an uppercase original hash from a phone', async () => {
    const db = mockPool([row('awaiting')], [row('signed')]);
    await recordSign(db.pool, { ...sign, originalSha256: sign.originalSha256.toUpperCase() });
    expectEvents(db, 'signed');
  });

  it('accepts a stored uppercase hash with CHAR padding', async () => {
    const current = { ...row('awaiting'), originalSha256: unable.originalSha256.toUpperCase() + ' ' };
    const db = mockPool([current], [row('unable')]);
    await recordUnable(db.pool, unable);
    expectEvents(db, 'unable');
  });

  it.each([false, true])('binds only the selected identity when noNric is %s and both values exist', async noNric => {
    const db = mockPool([row('awaiting')], [row('signed')]);
    const nric = { noNric, last4: '123A', idNote: '未携带护照' };
    await recordSign(db.pool, { ...sign, signer: { ...sign.signer, nric } });
    expect(db.statements[1].inputs).toMatchObject({
      noNric, nricLast4: noNric ? null : '123A', idNote: noNric ? '未携带护照' : null,
    });
  });

  it('stores a free-text note without any NRIC', async () => {
    const db = mockPool([row('awaiting')], [row('signed')]);
    await recordSign(db.pool, { ...sign, signer: { ...sign.signer, nric: { noNric: true, idNote: 'No ID' } } });
    expect(db.statements[1].inputs).toMatchObject({ noNric: true, nricLast4: null, idNote: 'No ID' });
    expectEvents(db, 'signed');
  });

  it('records unable with the same idempotency and witness columns', async () => {
    const db = mockPool([row('awaiting')], [row('unable')]);
    expect(await recordUnable(db.pool, unable)).toEqual({ replay: false, row: row('unable') });
    expect(db.statements[1].inputs).toMatchObject({
      status: 'unable', reason: 'other', note: 'Reason', clientSignId: 'request', witnessMobileUserId: 'mobile1',
    });
    expectEvents(db, 'unable');
  });

  for (const [name, run] of [
    ['sign', (pool: sql.ConnectionPool) => recordSign(pool, sign)],
    ['unable', (pool: sql.ConnectionPool) => recordUnable(pool, unable)],
  ] as const) {
    it(name + ' replays before checking void or hash, without a second event', async () => {
      const current = { ...row('voided'), clientSignId: 'request', originalSha256: 'different' };
      const db = mockPool([current]);
      expect(await run(db.pool)).toEqual({ replay: true, row: current });
      expect(db.statements).toHaveLength(1);
      expect(db.statements[0].inputs.id).toBe('doc');
      expectEvents(db);
    });

    it.each([
      [row('replaced'), 'REPLACED'], [{ ...row('awaiting'), originalSha256: 'changed' }, 'REPLACED'],
      [row('voided'), 'VOIDED'], [{ ...row('signed'), clientSignId: 'different' }, 'ALREADY_SIGNED'],
      [row('placing'), 'BAD_STATE'], [row('unable'), 'BAD_STATE'],
    ] as const)(name + ' rejects %j with %s', async (current, code) => {
      const db = mockPool([current]);
      await expect(run(db.pool)).rejects.toMatchObject({ code: 'AGREEMENT_SIGN_' + code, status: 409 });
      expect(db.statements).toHaveLength(1);
      expect(db.tx.rollback).toHaveBeenCalledOnce();
    });
  }
});

describe('stamp and transition guards', () => {
  it.each(['pending', 'failed'])('finishes a %s stamp', async stampStatus => {
    const db = mockPool([{ ...row('signed'), stampStatus }], [{ ...row('signed'), stampStatus: 'done' }]);
    await setStampResult(db.pool, 'doc', { ...stamped, signedSha256: stamped.signedSha256.toUpperCase() });
    expect(db.statements[1].inputs).toMatchObject({
      stampStatus: 'done', signedPhotoId: 'copy', signedUrl: stamped.signedUrl, signedSha256: stamped.signedSha256,
    });
    expectEvents(db, 'stamp_done');
  });

  it('records a failed stamp for retry', async () => {
    const db = mockPool([row('signed')], [{ ...row('signed'), stampStatus: 'failed' }]);
    await setStampResult(db.pool, 'doc', { ok: false });
    expect(db.statements[1].inputs.stampStatus).toBe('failed');
    expectEvents(db, 'stamp_failed');
  });

  it('rejects a missing locked row before writes', async () => {
    const db = mockPool([]);
    await expect(recordSign(db.pool, sign)).rejects.toMatchObject({ code: 'AGREEMENT_SIGN_BAD_STATE', status: 409 });
    expect(db.statements).toHaveLength(1);
    expect(db.tx.rollback).toHaveBeenCalledOnce();
  });

  it.each([0, 1.5, 3])('rejects signPage %s on a two-page scan', async signPage => {
    const db = mockPool([row('placing')]);
    await expect(confirmPlacement(db.pool, 'doc', { ...placement, signPage }, actor))
      .rejects.toMatchObject({ code: 'AGREEMENT_SIGN_BAD_STATE', status: 409 });
    expect(db.statements).toHaveLength(1);
    expect(db.tx.rollback).toHaveBeenCalledOnce();
  });

  it.each([
    ['confirm', row('awaiting'), (p: sql.ConnectionPool) => confirmPlacement(p, 'doc', placement, actor)],
    ['cancel', row('signed'), (p: sql.ConnectionPool) => cancelPlacing(p, 'doc', actor)],
    ['replace', row('unable'), (p: sql.ConnectionPool) => replaceSigning(p, 'doc', placing, actor)],
    ['cross-job', row('awaiting'), (p: sql.ConnectionPool) => replaceSigning(p, 'doc', { ...placing, jobId: 'other' }, actor)],
    ['void', row('awaiting'), (p: sql.ConnectionPool) => voidSigning(p, 'doc', 'why', actor)],
    ['stamp', row('voided'), (p: sql.ConnectionPool) => setStampResult(p, 'doc', stamped)],
    ['overwrite', { ...row('signed'), stampStatus: 'done' }, (p: sql.ConnectionPool) => setStampResult(p, 'doc', { ok: false })],
  ] as const)('rejects invalid %s before writes', async (_, current, run) => {
    const db = mockPool([current]);
    await expect(run(db.pool)).rejects.toMatchObject({ code: 'AGREEMENT_SIGN_BAD_STATE', status: 409 });
    expect(db.statements).toHaveLength(1);
    expect(db.tx.rollback).toHaveBeenCalledOnce();
  });
});

it('reads by id, active and historical statuses without write locks', async () => {
  const history = [row('replaced'), row('voided')];
  const db = mockPool([], [row('placing')], history);
  expect(await getById(db.pool, 'doc')).toBeNull();
  expect(await getActiveForJob(db.pool, 'job')).toEqual(row('placing'));
  expect(await getHistoryForJob(db.pool, 'job')).toEqual(history);
  const [byId, active, past] = db.statements;
  expect(byId.inputs.id).toBe('doc');
  expect(active.inputs.jobId).toBe('job');
  expect(Object.values(active.inputs)).toEqual(expect.arrayContaining(['placing', 'awaiting', 'signed', 'unable']));
  expect(Object.values(past.inputs)).toEqual(expect.arrayContaining(['replaced', 'voided']));
  expect(past.sql).toMatch(/ORDER BY created_at DESC/i);
  for (const s of db.statements) expect(s.sql).not.toContain('UPDLOCK');
});

it('clamps to receipt outside the inclusive seven-day / five-minute window', () => {
  const received = new Date('2026-12-10T00:00:00Z');
  const week = 7 * 86400;
  for (const seconds of [-week - 1, -week, -30, 0, 300, 301]) {
    const device = new Date(received.getTime() + seconds * 1000);
    expect(clampSignedAt(device, received)).toEqual(seconds < -week || seconds > 300 ? received : device);
  }
  expect(clampSignedAt(null, received)).toEqual(received);
  expect(clampSignedAt(new Date(NaN), received)).toEqual(received);
});

it('accepts office upload paths and rejects unsafe file URLs before writing', async () => {
  const db = mockPool([row('placing')]);
  await createPlacing(db.pool, { ...placing, originalUrl: '/api/uploads/photo' });
  expectEvents(db, 'placing');
  const unsafe = 'https://example.test/file';
  const bad = mockPool([row('awaiting')], [row('signed')]);
  await expect(createPlacing(bad.pool, { ...placing, originalUrl: unsafe })).rejects.toThrow();
  await expect(recordSign(bad.pool, { ...sign, signatureUrl: unsafe })).rejects.toThrow();
  await expect(setStampResult(bad.pool, 'doc', { ...stamped, signedUrl: unsafe })).rejects.toThrow();
  expect(bad.statements.some(s => /^\s*(INSERT|UPDATE|DELETE)\b/i.test(s.sql))).toBe(false);
});

it('rolls back the replacement and both event writes as one unit if the final event fails', async () => {
  const failure = new Error('second event failed');
  const db = mockPool([row('awaiting')], [row('replaced')], [], [row('placing')], failure);
  await expect(replaceSigning(db.pool, 'doc', placing, actor)).rejects.toBe(failure);
  expect(db.tx.rollback).toHaveBeenCalledOnce();
  expect(db.tx.commit).not.toHaveBeenCalled();
  expect(db.statements.every(s => s.inTransaction)).toBe(true);
});

it('preserves the original SQL error when rollback also fails', async () => {
  const failure = new Error('query failed');
  const db = mockPool(failure);
  const rollbackError = new Error('connection closed');
  db.tx.rollback.mockRejectedValueOnce(rollbackError);
  await expect(createPlacing(db.pool, placing)).rejects.toBe(failure);
  expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/^\[agreement-signing\]/), rollbackError);
});

describe('recordSent', () => {
  it('stores the first address and the joined list, truncated to the column sizes, with a sent event', async () => {
    const long = `${'x'.repeat(260)}@example.com`;
    const to = [long, ...Array.from({ length: 2 }, (_, i) => `${'y'.repeat(390)}${i}@example.com`)];
    const db = mockPool([row('signed')], []);
    await recordSent(db.pool, 'doc', to, 'mobile1');
    expect(db.statements[0].sql).toMatch(/customer_email = @email, sent_to = @sentTo, sent_at = GETDATE\(\)/);
    expect(db.statements[0].inputs.email).toBe(long.slice(0, 255));
    expect(db.statements[0].inputs.sentTo).toBe(to.join(', ').slice(0, 800));
    expectEvents(db, 'sent');
  });

  it('stores a short list as given', async () => {
    const db = mockPool([row('signed')], []);
    await recordSent(db.pool, 'doc', ['a@example.com', 'b@example.com'], 'mobile1');
    expect(db.statements[0].inputs).toMatchObject({ email: 'a@example.com', sentTo: 'a@example.com, b@example.com' });
  });
});
