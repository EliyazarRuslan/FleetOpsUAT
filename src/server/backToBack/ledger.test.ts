import { beforeEach, describe, expect, it, vi } from 'vitest';

type Bound = { name: string; type: unknown; value: unknown };
type Call = { inputs: Bound[]; text: string };

const calls: Call[] = [];
let nextResult: { recordset?: unknown[]; rowsAffected?: number[] } = { recordset: [], rowsAffected: [0] };

function fakeRequest() {
  const call: Call = { inputs: [], text: '' };
  const req = {
    input(name: string, type: unknown, value: unknown) {
      call.inputs.push({ name, type, value });
      return req;
    },
    async query(text: string) {
      call.text = text;
      calls.push(call);
      return nextResult;
    },
  };
  return req;
}

const readRequest = vi.fn(fakeRequest);
const writeRequest = vi.fn(fakeRequest);

vi.mock('@/lib/db', () => {
  const t = (name: string) => Object.assign((len?: unknown) => ({ name, len }), { typeName: name });
  return {
    getReadPool: vi.fn(async () => ({ request: readRequest })),
    getPool: vi.fn(async () => ({ request: writeRequest })),
    sql: {
      Int: t('Int'), NVarChar: t('NVarChar'), Decimal: t('Decimal'), Date: t('Date'), MAX: -1,
    },
  };
});

import {
  closeBackToBack,
  findBackToBackByClientRequest,
  getBackToBack,
  insertBackToBack,
  listBackToBack,
  lockBackToBack,
  mapBackToBackRow,
  markUndone,
  openBackToBackByRole,
  openBackToBackForJob,
  type BackToBackExecutor,
  type NewBackToBack,
} from './ledger';
import { getPool } from '@/lib/db';

const txMock = { request: vi.fn(fakeRequest) };
const tx = txMock as unknown as BackToBackExecutor;

const newRow = (over: Partial<NewBackToBack> = {}): NewBackToBack => ({
  sourceJobId: 'job-1',
  sourcePairSeq: 2,
  bJobId: 'job-2',
  customerVehicle: 'SNB1234A',
  plannedVehicle: 'SKA5678B',
  actualVehicle: 'SKC9012C',
  customerCode: 'C001',
  company: 'Acme Pte Ltd',
  reason: 'NOT_ON_SITE',
  reasonText: null,
  remark: 'Customer at lobby',
  photoUrl: '/uploads/b2b/1.jpg',
  gpsLat: 1.3521,
  gpsLng: 103.8198,
  createdByMobileUserId: 'cuid-ccr-1',
  createdByName: 'Ali',
  chainRootId: null,
  ...over,
});

const dbRow = {
  id: 7, source_job_id: 'job-1', source_pair_seq: 2, b_job_id: 'job-2',
  customer_vehicle: 'SNB1234A', planned_vehicle: 'SKA5678B', actual_vehicle: 'SKC9012C',
  customer_code: 'C001', company: 'Acme Pte Ltd', reason: 'OTHER', reason_text: 'Car at wash',
  remark: null, photo_url: null, gps_lat: '1.352100', gps_lng: 103.8198,
  created_by_mobile_user_id: 'cuid-ccr-1', created_by_name: 'Ali',
  created_at: new Date('2026-12-02T10:15:00Z'), status: 'OPEN', closed_how: null, closed_at: null,
  closed_by: null, chain_root_id: null, undone_at: null, undone_by: null, undo_reason: null,
};

const last = () => calls[calls.length - 1];

/** Answer the next queries in order (then fall back to nextResult). */
let script: unknown[][] = [];
function scripted(recordsets: unknown[][]) {
  calls.length = 0;
  script = [...recordsets];
  txMock.request.mockImplementation(() => {
    const req = fakeRequest();
    const query = req.query.bind(req);
    req.query = async (text: string) => {
      const res = await query(text);
      const next = script.shift();
      return next ? { recordset: next, rowsAffected: [next.length] } : res;
    };
    return req;
  });
}
const value = (call: Call, name: string) => call.inputs.find((i) => i.name === name)?.value;

/** Every bound string value must reach SQL Server as a parameter, never in the text. */
function expectNoInterpolation(call: Call) {
  for (const i of call.inputs) {
    if (typeof i.value === 'string' && i.value.length > 2) expect(call.text).not.toContain(i.value);
  }
}

beforeEach(() => {
  calls.length = 0;
  nextResult = { recordset: [], rowsAffected: [0] };
  readRequest.mockClear();
  writeRequest.mockClear();
  txMock.request.mockReset().mockImplementation(fakeRequest);
  script = [];
});

describe('mapBackToBackRow', () => {
  it('maps every column to the camel-case record', () => {
    expect(mapBackToBackRow(dbRow)).toEqual({
      id: 7, sourceJobId: 'job-1', sourcePairSeq: 2, bJobId: 'job-2',
      customerVehicle: 'SNB1234A', plannedVehicle: 'SKA5678B', actualVehicle: 'SKC9012C',
      customerCode: 'C001', company: 'Acme Pte Ltd', reason: 'OTHER', reasonText: 'Car at wash',
      remark: null, photoUrl: null, gpsLat: 1.3521, gpsLng: 103.8198,
      createdByMobileUserId: 'cuid-ccr-1', createdByName: 'Ali',
      createdAt: '2026-12-02T18:15:00.000+08:00', status: 'OPEN', closedHow: null, closedAt: null,
      closedBy: null, chainRootId: null, undoneAt: null, undoneBy: null, undoReason: null,
    });
  });

  it('reads SQL wall-time text (CONVERT style 126) as an explicit +08:00 ISO, and maps closed / undone fields', () => {
    const r = mapBackToBackRow({
      ...dbRow, status: 'CLOSED', closed_how: 'CHAINED', closed_at: '2026-12-03T09:00:00.000',
      undone_at: '2026-12-04T23:30:00.000', closed_by: 'Office', chain_root_id: 3, gps_lat: null, gps_lng: null,
    });
    expect(r).toMatchObject({
      status: 'CLOSED', closedHow: 'CHAINED', closedAt: '2026-12-03T09:00:00.000+08:00', closedBy: 'Office',
      undoneAt: '2026-12-04T23:30:00.000+08:00', chainRootId: 3, gpsLat: null, gpsLng: null,
    });
    expect(new Date(r.closedAt as string).toISOString()).toBe('2026-12-03T01:00:00.000Z');
  });
});

describe('insertBackToBack', () => {
  it('inserts on the caller’s transaction with every value bound, and returns the new id', async () => {
    nextResult = { recordset: [{ id: 41 }], rowsAffected: [1] };
    await expect(insertBackToBack(tx, newRow())).resolves.toBe(41);
    expect(txMock.request).toHaveBeenCalledTimes(1);
    expect(writeRequest).not.toHaveBeenCalled();
    expect(readRequest).not.toHaveBeenCalled();
    const c = last();
    expect(c.text).toContain('INSERT INTO fc_back_to_back');
    expect(c.text).toContain('OUTPUT INSERTED.id');
    expect(c.text).toMatch(/'OPEN'/);
    expect(value(c, 'sourceJobId')).toBe('job-1');
    expect(value(c, 'sourcePairSeq')).toBe(2);
    expect(value(c, 'bJobId')).toBe('job-2');
    expect(value(c, 'customerVehicle')).toBe('SNB1234A');
    expect(value(c, 'plannedVehicle')).toBe('SKA5678B');
    expect(value(c, 'actualVehicle')).toBe('SKC9012C');
    expect(value(c, 'customerCode')).toBe('C001');
    expect(value(c, 'company')).toBe('Acme Pte Ltd');
    expect(value(c, 'reason')).toBe('NOT_ON_SITE');
    expect(value(c, 'reasonText')).toBeNull();
    expect(value(c, 'remark')).toBe('Customer at lobby');
    expect(value(c, 'photoUrl')).toBe('/uploads/b2b/1.jpg');
    expect(value(c, 'gpsLat')).toBe(1.3521);
    expect(value(c, 'gpsLng')).toBe(103.8198);
    expect(value(c, 'createdBy')).toBe('cuid-ccr-1');
    expect(value(c, 'createdByName')).toBe('Ali');
    expect(value(c, 'chainRootId')).toBeNull();
    expectNoInterpolation(c);
  });

  it('upper-cases and trims the plates', async () => {
    nextResult = { recordset: [{ id: 1 }], rowsAffected: [1] };
    await insertBackToBack(tx, newRow({ customerVehicle: ' snb1234a ', actualVehicle: 'skc9012c' }));
    expect(value(last(), 'customerVehicle')).toBe('SNB1234A');
    expect(value(last(), 'actualVehicle')).toBe('SKC9012C');
  });

  it.each([
    ['a photo outside /uploads/', { photoUrl: 'https://evil.example/x.jpg' }],
    ['a traversal photo path', { photoUrl: '/uploads/../etc/passwd' }],
    ['Other with no text', { reason: 'OTHER' as const, reasonText: null }],
    ['an unknown reason', { reason: 'LATE' as never }],
    ['a blank plate', { actualVehicle: '  ' }],
    ['B equal to R', { actualVehicle: 'SNB1234A' }],
    ['a blank company', { company: ' ' }],
    ['a latitude out of range', { gpsLat: 123 }],
  ])('rejects %s without touching the DB', async (_label, over) => {
    await expect(insertBackToBack(tx, newRow(over))).rejects.toThrow();
    expect(txMock.request).not.toHaveBeenCalled();
  });

  it('accepts Other with text', async () => {
    nextResult = { recordset: [{ id: 2 }], rowsAffected: [1] };
    await insertBackToBack(tx, newRow({ reason: 'OTHER', reasonText: ' Car at wash ' }));
    expect(value(last(), 'reasonText')).toBe('Car at wash');
  });

  it('binds the confirm clientRequestId (null when absent)', async () => {
    nextResult = { recordset: [{ id: 3 }], rowsAffected: [1] };
    const uuid = '7b4f3f6e-2a59-4d43-9a63-2f1f8d1f0c11';
    await insertBackToBack(tx, newRow({ clientRequestId: uuid }));
    expect(last().text).toContain('client_request_id');
    expect(value(last(), 'clientRequestId')).toBe(uuid);
    await insertBackToBack(tx, newRow());
    expect(value(last(), 'clientRequestId')).toBeNull();
  });

  it('rejects a clientRequestId that is not a uuid', async () => {
    await expect(insertBackToBack(tx, newRow({ clientRequestId: 'not-a-uuid' }))).rejects.toThrow();
    expect(txMock.request).not.toHaveBeenCalled();
  });
});

describe('findBackToBackByClientRequest', () => {
  const uuid = '7b4f3f6e-2a59-4d43-9a63-2f1f8d1f0c11';

  it('finds the CCR’s row for that request on the transaction, under an update lock', async () => {
    nextResult = { recordset: [{ id: 9, source_job_id: 'job-1', b_job_id: 'job-2', actual_vehicle: 'SGB2222B' }], rowsAffected: [1] };
    await expect(findBackToBackByClientRequest(tx, 'cuid-ccr-1', uuid)).resolves.toEqual({
      id: 9, sourceJobId: 'job-1', bJobId: 'job-2', actualVehicle: 'SGB2222B',
    });
    const c = last();
    expect(txMock.request).toHaveBeenCalledTimes(1);
    expect(c.text).toMatch(/WITH \(UPDLOCK, HOLDLOCK\)/);
    expect(c.text).toContain('created_by_mobile_user_id = @user AND client_request_id = @req');
    expect(value(c, 'user')).toBe('cuid-ccr-1');
    expect(value(c, 'req')).toBe(uuid);
    expectNoInterpolation(c);
  });

  it('returns null when none, and for a blank id without querying', async () => {
    await expect(findBackToBackByClientRequest(tx, 'cuid-ccr-1', uuid)).resolves.toBeNull();
    txMock.request.mockClear();
    await expect(findBackToBackByClientRequest(tx, 'cuid-ccr-1', ' ')).resolves.toBeNull();
    expect(txMock.request).not.toHaveBeenCalled();
  });
});

describe('getBackToBack', () => {
  it('reads one row on the read pool by bound id', async () => {
    nextResult = { recordset: [dbRow] };
    const r = await getBackToBack(7);
    expect(r?.id).toBe(7);
    expect(readRequest).toHaveBeenCalledTimes(1);
    expect(vi.mocked(getPool)).not.toHaveBeenCalled();
    expect(last().text).toContain('FROM fc_back_to_back');
    expect(last().text).toContain('id = @id');
    expect(value(last(), 'id')).toBe(7);
    for (const col of ['created_at', 'closed_at', 'undone_at'])
      expect(last().text).toContain(`CONVERT(varchar(23), ${col}, 126) AS ${col}`);
  });

  it('returns null when missing, and for a bad id without querying', async () => {
    await expect(getBackToBack(99)).resolves.toBeNull();
    readRequest.mockClear();
    await expect(getBackToBack(-1)).resolves.toBeNull();
    await expect(getBackToBack(1.5)).resolves.toBeNull();
    expect(readRequest).not.toHaveBeenCalled();
  });
});

describe('openBackToBackForJob', () => {
  it('finds the open row where the job is the source or B job, on the read pool', async () => {
    nextResult = { recordset: [dbRow] };
    const r = await openBackToBackForJob("job-1' OR 1=1 --");
    expect(r?.id).toBe(7);
    expect(readRequest).toHaveBeenCalledTimes(1);
    const c = last();
    expect(c.text).toMatch(/source_job_id = @jobId OR b_job_id = @jobId/);
    expect(c.text).toContain("status = 'OPEN'");
    expect(value(c, 'jobId')).toBe("job-1' OR 1=1 --");
    expectNoInterpolation(c);
  });

  it('on a transaction with no open row: one plain id read, no locking hint (normal jobs pay nothing)', async () => {
    nextResult = { recordset: [] };
    await expect(openBackToBackForJob('job-1', tx)).resolves.toBeNull();
    expect(txMock.request).toHaveBeenCalledTimes(1);
    expect(readRequest).not.toHaveBeenCalled();
    expect(last().text).toMatch(/SELECT TOP 1 id FROM fc_back_to_back\s+WHERE status = 'OPEN' AND \(source_job_id = @jobId OR b_job_id = @jobId\)/);
    expect(last().text).not.toMatch(/UPDLOCK|HOLDLOCK|ROWLOCK/);
  });

  it('on a transaction with an open row: locks it by primary key and re-checks it is still OPEN', async () => {
    scripted([[{ id: 7 }], [dbRow]]);
    await expect(openBackToBackForJob('job-1', tx)).resolves.toMatchObject({ id: 7, status: 'OPEN' });
    expect(calls).toHaveLength(2);
    expect(calls[0].text).not.toMatch(/UPDLOCK|HOLDLOCK|ROWLOCK/);
    expect(calls[1].text).toMatch(/FROM fc_back_to_back WITH \(UPDLOCK, HOLDLOCK\)\s+WHERE id = @id/);
    expect(value(calls[1], 'id')).toBe(7);
  });

  it('on a transaction: null when the row stopped being OPEN before the lock', async () => {
    scripted([[{ id: 7 }], [{ ...dbRow, status: 'CLOSED' }]]);
    await expect(openBackToBackForJob('job-1', tx)).resolves.toBeNull();
  });
});

describe('openBackToBackByRole', () => {
  it('source: only rows this job started (a B job whose own row is open may start a new one)', async () => {
    nextResult = { recordset: [dbRow] };
    await expect(openBackToBackByRole('job-1', 'source')).resolves.toMatchObject({ id: 7 });
    const c = last();
    expect(c.text).toMatch(/AND source_job_id = @jobId/);
    expect(c.text).not.toContain('b_job_id = @jobId');
    expect(c.text).toContain("status = 'OPEN'");
    expect(value(c, 'jobId')).toBe('job-1');
    expectNoInterpolation(c);
  });

  it('b-job on a transaction, no row (a normal Submit): one plain id read, no locking hint', async () => {
    nextResult = { recordset: [] };
    await expect(openBackToBackByRole('job-2', 'b-job', tx)).resolves.toBeNull();
    expect(calls).toHaveLength(1);
    const c = last();
    expect(c.text).toMatch(/SELECT TOP 1 id FROM fc_back_to_back\s+WHERE status = 'OPEN' AND b_job_id = @jobId/);
    expect(c.text).not.toContain('source_job_id = @jobId');
    expect(c.text).not.toMatch(/UPDLOCK|HOLDLOCK|ROWLOCK/);
    expect(readRequest).not.toHaveBeenCalled();
  });

  it('b-job on a transaction, row exists: locks it by primary key, then re-checks OPEN', async () => {
    scripted([[{ id: 7 }], [dbRow]]);
    await expect(openBackToBackByRole('job-2', 'b-job', tx)).resolves.toMatchObject({ id: 7, bJobId: 'job-2' });
    expect(calls).toHaveLength(2);
    expect(calls[1].text).toMatch(/FROM fc_back_to_back WITH \(UPDLOCK, HOLDLOCK\)\s+WHERE id = @id/);
    expect(value(calls[1], 'id')).toBe(7);
    scripted([[{ id: 7 }], [{ ...dbRow, status: 'UNDONE' }]]);
    await expect(openBackToBackByRole('job-2', 'b-job', tx)).resolves.toBeNull();
  });

  it('skips the query for a blank or oversized job id', async () => {
    await expect(openBackToBackByRole(' ', 'source')).resolves.toBeNull();
    await expect(openBackToBackByRole('x'.repeat(101), 'b-job')).resolves.toBeNull();
    expect(readRequest).not.toHaveBeenCalled();
  });
});

describe('lockBackToBack', () => {
  it('reads one row by id on the transaction under an update lock', async () => {
    nextResult = { recordset: [dbRow] };
    await expect(lockBackToBack(tx, 7)).resolves.toMatchObject({ id: 7, status: 'OPEN' });
    const c = last();
    expect(c.text).toMatch(/FROM fc_back_to_back WITH \(UPDLOCK, HOLDLOCK\)\s+WHERE id = @id/);
    expect(value(c, 'id')).toBe(7);
  });

  it('null for a bad id without a query, and for a missing row', async () => {
    await expect(lockBackToBack(tx, 0)).resolves.toBeNull();
    expect(txMock.request).not.toHaveBeenCalled();
    nextResult = { recordset: [] };
    await expect(lockBackToBack(tx, 8)).resolves.toBeNull();
  });
});

describe('closeBackToBack', () => {
  it('closes an OPEN row on the transaction with bound values', async () => {
    nextResult = { rowsAffected: [1] };
    await expect(closeBackToBack(tx, 7, 'SWAP', 'Ali')).resolves.toBe(true);
    const c = last();
    expect(c.text).toContain('UPDATE fc_back_to_back');
    expect(c.text).toContain("status = 'CLOSED'");
    expect(c.text).toContain('closed_at = GETDATE()');
    expect(c.text).toMatch(/WHERE id = @id AND status = 'OPEN'/);
    expect(value(c, 'id')).toBe(7);
    expect(value(c, 'how')).toBe('SWAP');
    expect(value(c, 'by')).toBe('Ali');
    expectNoInterpolation(c);
  });

  it('reports false when the row was not open', async () => {
    nextResult = { rowsAffected: [0] };
    await expect(closeBackToBack(tx, 7, 'SEPARATE', 'Office')).resolves.toBe(false);
  });

  it('rejects an unknown close kind or blank actor', async () => {
    await expect(closeBackToBack(tx, 7, 'LOST' as never, 'Ali')).rejects.toThrow();
    await expect(closeBackToBack(tx, 7, 'SWAP', ' ')).rejects.toThrow();
    expect(txMock.request).not.toHaveBeenCalled();
  });
});

describe('markUndone', () => {
  it('undoes an OPEN row on the transaction with bound values', async () => {
    nextResult = { rowsAffected: [1] };
    await expect(markUndone(tx, 7, 'Coordinator', ' Wrong car ')).resolves.toBe(true);
    const c = last();
    expect(c.text).toContain("status = 'UNDONE'");
    expect(c.text).toContain('undone_at = GETDATE()');
    expect(c.text).toMatch(/WHERE id = @id AND status = 'OPEN'/);
    expect(value(c, 'by')).toBe('Coordinator');
    expect(value(c, 'reason')).toBe('Wrong car');
    expectNoInterpolation(c);
  });

  it('reports false when the row was not open; rejects a blank reason', async () => {
    nextResult = { rowsAffected: [0] };
    await expect(markUndone(tx, 7, 'Coordinator', 'x')).resolves.toBe(false);
    txMock.request.mockClear();
    await expect(markUndone(tx, 7, 'Coordinator', '  ')).rejects.toThrow();
    expect(txMock.request).not.toHaveBeenCalled();
  });
});

describe('listBackToBack', () => {
  it('lists newest first on the read pool with no filter', async () => {
    nextResult = { recordset: [dbRow] };
    const rows = await listBackToBack({});
    expect(rows).toHaveLength(1);
    expect(readRequest).toHaveBeenCalledTimes(1);
    const c = last();
    expect(c.text).toContain('ORDER BY created_at DESC, id DESC');
    expect(c.text).toContain('TOP (@limit)');
    expect(value(c, 'limit')).toBe(200);
    expect(c.text).not.toContain('@status');
  });

  it('binds every filter value', async () => {
    const evil = "SNB' OR 1=1 --";
    await listBackToBack({ status: 'OPEN', from: '2026-12-01', to: '2026-12-31', vehicle: evil, jobId: 'job-9', limit: 50 });
    const c = last();
    expect(value(c, 'status')).toBe('OPEN');
    expect(value(c, 'from')).toBe('2026-12-01');
    expect(value(c, 'to')).toBe('2026-12-31');
    expect(c.inputs.find((i) => i.name === 'from')?.type).toEqual({ name: 'NVarChar', len: 10 });
    expect(c.inputs.find((i) => i.name === 'to')?.type).toEqual({ name: 'NVarChar', len: 10 });
    expect(value(c, 'vehicle')).toBe("SNB' OR 1=1 --");
    expect(value(c, 'jobId')).toBe('job-9');
    expect(value(c, 'limit')).toBe(50);
    expect(c.text).toContain('created_at >= CAST(@from AS date)');
    expect(c.text).toContain('created_at < DATEADD(day, 1, CAST(@to AS date))');
    expect(c.text).toMatch(/customer_vehicle = @vehicle OR planned_vehicle = @vehicle OR actual_vehicle = @vehicle/);
    expectNoInterpolation(c);
  });

  it('binds each id filter value as a parameter', async () => {
    await listBackToBack({ ids: [4, 9] });
    const c = last();
    expect(value(c, 'rowId0')).toBe(4);
    expect(value(c, 'rowId1')).toBe(9);
    expect(c.text).toContain('id IN (@rowId0,@rowId1)');
    expectNoInterpolation(c);
  });

  it('caps the limit and rejects malformed filters', async () => {
    await listBackToBack({ limit: 100000 });
    expect(value(last(), 'limit')).toBe(1000);
    readRequest.mockClear();
    await expect(listBackToBack({ from: '01/12/2026' })).rejects.toThrow();
    await expect(listBackToBack({ status: 'GONE' as never })).rejects.toThrow();
    expect(readRequest).not.toHaveBeenCalled();
  });
});
