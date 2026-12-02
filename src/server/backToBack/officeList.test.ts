import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(), sql: {} }));
vi.mock('./ledger', () => ({ listBackToBack: vi.fn(), BACK_TO_BACK_LIST_MAX_LIMIT: 1000 }));
vi.mock('@/server/reports/defs/back-to-back', async () => {
  const MS = 86_400_000;
  return {
    daysPending: (row: { createdAt: string | null }, root: string | null, now: number) =>
      Math.floor((now - Date.parse(root ?? row.createdAt ?? '')) / MS),
  };
});

import { toOfficeRow } from './officeList';
import type { BackToBackRecord } from '@/lib/backToBack/types';

const row = (over: Partial<BackToBackRecord> = {}): BackToBackRecord => ({
  id: 77, sourceJobId: 'job-r', sourcePairSeq: 2, bJobId: 'job-b', customerVehicle: 'SNB1234A', plannedVehicle: 'SKA5678B',
  actualVehicle: 'SKC9012C', customerCode: null, company: 'Acme', reason: 'NOT_ON_SITE', reasonText: null, remark: null,
  photoUrl: '/uploads/b2b/1.jpg', gpsLat: null, gpsLng: null, createdByMobileUserId: 'mu', createdByName: 'Ravi',
  createdAt: '2026-12-01T10:00:00.000+08:00', status: 'OPEN', closedHow: null, closedAt: null, closedBy: null,
  chainRootId: null, undoneAt: null, undoneBy: null, undoReason: null, ...over,
});

const NOW = Date.parse('2026-12-04T11:00:00.000+08:00');
const jobs = (bStatus: string | null) => new Map([
  ['job-r', { status: 'COMPLETED', ref: 'CRSVC1' }],
  ['job-b', { status: bStatus, ref: 'CRSVC2' }],
]);

describe('toOfficeRow', () => {
  it('adds days pending and the jobs’ statuses', () => {
    const out = toOfficeRow(row(), new Map(), jobs('WORKSHOP'), NOW);
    expect(out).toMatchObject({ daysPending: 3, sourceJobStatus: 'COMPLETED', sourceJobRef: 'CRSVC1', bJobStatus: 'WORKSHOP', bJobRef: 'CRSVC2', bJobClosed: false });
  });

  it('counts a chain from its first link', () => {
    const out = toOfficeRow(row({ chainRootId: 70 }), new Map([[70, '2026-11-24T10:00:00.000+08:00']]), jobs('WORKSHOP'), NOW);
    expect(out.daysPending).toBe(10);
  });

  it.each(['COMPLETED', 'CANCELLED', 'FAILED'])('flags an OPEN row whose B job is %s', (status) => {
    expect(toOfficeRow(row(), new Map(), jobs(status), NOW).bJobClosed).toBe(true);
  });

  it('never flags a closed row', () => {
    expect(toOfficeRow(row({ status: 'CLOSED' }), new Map(), jobs('COMPLETED'), NOW).bJobClosed).toBe(false);
  });

  it('drops a photo URL that is not ours', () => {
    expect(toOfficeRow(row({ photoUrl: 'https://evil.example/x.jpg' }), new Map(), jobs(null), NOW).photoUrl).toBeNull();
    expect(toOfficeRow(row({ photoUrl: '/uploads/../etc' }), new Map(), jobs(null), NOW).photoUrl).toBeNull();
  });
});
