import { describe, expect, it } from 'vitest';
import type { RecoveryDto } from '@/lib/mobile/types';
import {
  isUnclaimed,
  recoveryFacts,
  recoveryJobType,
  recoveryOwnership,
  recoveryRefs,
  recoverySignal,
} from './recoveryRow.helpers';

const rec = (over: Partial<RecoveryDto> = {}): RecoveryDto => ({
  id: 'r1',
  vehicleNumber: 'SGL1',
  vehicleModel: 'Hilux',
  summary: 'Flat tyre',
  severity: 'MEDIUM',
  status: 'OPEN',
  towRequired: false,
  reportedAt: '2026-10-13T01:00:00Z',
  ...over,
});

describe('recoverySignal — one consolidated urgency signal', () => {
  it('URGENT + High severity collapse into ONE red "Urgent" with the detail on demand', () => {
    const s = recoverySignal(rec({ urgency: 'URGENT', severity: 'HIGH' }));
    expect(s).toMatchObject({ label: 'Urgent', tone: 'danger' });
    expect(s?.detail).toBe('Urgency: URGENT · Severity: HIGH');
  });

  it('high severity without urgency is a warning, not red', () => {
    expect(recoverySignal(rec({ severity: 'HIGH' }))).toMatchObject({ label: 'High severity', tone: 'warning' });
  });

  it('ordinary open jobs carry no signal', () => {
    expect(recoverySignal(rec())).toBeNull();
    expect(recoverySignal(rec({ urgency: 'OPEN', severity: 'LOW' }))).toBeNull();
  });

  it('red only while actionable: holds, workshop and resolved suppress urgency', () => {
    expect(recoverySignal(rec({ urgency: 'URGENT', holdStatus: 'PENDED' }))).toBeNull();
    expect(recoverySignal(rec({ urgency: 'URGENT', atWorkshop: true }))).toMatchObject({ label: 'At workshop', tone: 'info' });
    expect(recoverySignal(rec({ urgency: 'URGENT', status: 'RESOLVED' }))).toMatchObject({ label: 'Resolved', tone: 'success' });
  });
});

describe('recoveryOwnership', () => {
  it('mine → Yours', () => {
    expect(recoveryOwnership(rec({ mine: true, assigneeName: 'Me' }))).toEqual({ kind: 'mine', label: 'Yours' });
  });

  it('unclaimed → Open pool', () => {
    const o = recoveryOwnership(rec({ assigneeName: null }));
    expect(o.kind).toBe('pool');
    expect(o.label).toMatch(/^Open pool/);
  });

  it('held by someone else → Taken by <name>', () => {
    expect(recoveryOwnership(rec({ assigneeName: 'Ken' }))).toEqual({ kind: 'other', label: 'Taken by Ken' });
  });

  it('closed cases without a holder are not called "open pool"', () => {
    expect(recoveryOwnership(rec({ status: 'RESOLVED' })).kind).toBe('unassigned');
    expect(recoveryOwnership(rec({ atWorkshop: true })).kind).toBe('unassigned');
  });
});

describe('recovery facts, refs, type', () => {
  it('tow / replacement are neutral facts, not urgency', () => {
    expect(recoveryFacts(rec({ towRequired: true, replacementNeeded: true }))).toEqual([
      'Tow required',
      'Replacement required',
    ]);
    expect(recoveryFacts(rec())).toEqual([]);
  });

  it('references and customer are collapsed details', () => {
    const refs = recoveryRefs({ ...rec({ customerName: 'ACME', urgency: 'URGENT' }), detailId: 'CRSR001' });
    expect(refs.find((r) => r.label === 'Job no.')).toMatchObject({ value: 'CRSR001', code: true });
    expect(refs.find((r) => r.label === 'Customer')?.value).toBe('ACME');
  });

  it('job type from incident type', () => {
    expect(recoveryJobType(rec({ incidentType: 'ACCIDENT' }))).toBe('Accident');
    expect(recoveryJobType(rec({ incidentType: null }))).toBe('Breakdown');
  });

  it('isUnclaimed unchanged', () => {
    expect(isUnclaimed(rec())).toBe(true);
    expect(isUnclaimed(rec({ assigneeName: 'X' }))).toBe(false);
    expect(isUnclaimed(rec({ atWorkshop: true }))).toBe(false);
    expect(isUnclaimed(rec({ status: 'resolved' }))).toBe(false);
  });
});
