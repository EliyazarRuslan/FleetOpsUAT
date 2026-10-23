import { describe, expect, it } from 'vitest';
import {
  ACCIDENT_STATUSES,
  canTransition,
  effectiveStatus,
  nextStatuses,
  sectionForStatus,
  statusFromSection,
  statusStamps,
} from './vocabulary';
import { registerOfSection, REGISTER_SECTIONS } from '@/lib/accidentCases';

describe('status pipeline', () => {
  it('runs REPORTED → TOWED → IN_WORKSHOP → UNDER_REPAIR → QC → CLOSED', () => {
    expect(ACCIDENT_STATUSES).toEqual(['REPORTED', 'TOWED', 'IN_WORKSHOP', 'UNDER_REPAIR', 'QC', 'CLOSED']);
    for (let i = 1; i < ACCIDENT_STATUSES.length; i++) {
      expect(canTransition(ACCIDENT_STATUSES[i - 1], ACCIDENT_STATUSES[i])).toBe(true);
    }
  });

  it('allows the documented shortcuts and corrections', () => {
    expect(canTransition('REPORTED', 'IN_WORKSHOP')).toBe(true); // driven in, no tow
    expect(canTransition('REPORTED', 'CLOSED')).toBe(true); // record only, no repair
    expect(canTransition('QC', 'UNDER_REPAIR')).toBe(true); // failed QC
    expect(canTransition('CLOSED', 'REPORTED')).toBe(true); // reopen
  });

  it('rejects skips, no-ops and unknown statuses', () => {
    expect(canTransition('REPORTED', 'QC')).toBe(false);
    expect(canTransition('TOWED', 'CLOSED')).toBe(false);
    expect(canTransition('QC', 'QC')).toBe(false);
    expect(canTransition('NOPE' as never, 'QC')).toBe(false);
  });

  it('lists every reachable next status for the pipeline buttons', () => {
    expect(nextStatuses('QC')).toEqual(['UNDER_REPAIR', 'CLOSED']);
    expect(nextStatuses('CLOSED')).toEqual(['REPORTED']);
  });
});

describe('status ↔ legacy section', () => {
  it('workshop statuses write the In Workshop band', () => {
    for (const s of ['IN_WORKSHOP', 'UNDER_REPAIR', 'QC'] as const) {
      expect(sectionForStatus(s, 'Active Backlog')).toBe('In Workshop');
    }
  });

  it('CLOSED lands in the Repair Done register, keeping a Repair Done band', () => {
    expect(sectionForStatus('CLOSED', 'In Workshop')).toBe('Repair Completed');
    expect(sectionForStatus('CLOSED', 'Claiming TP')).toBe('Claiming TP');
  });

  it('REPORTED / TOWED keep an arrangement band but leave In Workshop and Repair Done', () => {
    expect(sectionForStatus('TOWED', 'AETOS (PENDING FOR ARRANGEMENT)')).toBe('AETOS (PENDING FOR ARRANGEMENT)');
    expect(sectionForStatus('REPORTED', 'In Workshop')).toBe('Active Backlog');
    expect(sectionForStatus('REPORTED', 'Repair Completed')).toBe('Active Backlog');
    expect(sectionForStatus('REPORTED', null)).toBe('Active Backlog');
  });

  it('every status maps into the register the old board expects', () => {
    for (const s of ACCIDENT_STATUSES) {
      const register = registerOfSection(sectionForStatus(s, null));
      expect(register).toBe(s === 'CLOSED' ? 'REPAIR_DONE' : 'BACKLOG');
    }
  });

  it('derives a display status for legacy rows from section', () => {
    expect(statusFromSection(null)).toBe('REPORTED');
    expect(statusFromSection('In Workshop')).toBe('IN_WORKSHOP');
    for (const band of REGISTER_SECTIONS.REPAIR_DONE) expect(statusFromSection(band.key)).toBe('CLOSED');
    expect(statusFromSection('- TO CHECK / BILL UPON CLOSE RENTAL -')).toBe('REPORTED');
  });

  it('effectiveStatus prefers the stored status', () => {
    expect(effectiveStatus({ status: 'QC', section: 'Active Backlog' })).toBe('QC');
    expect(effectiveStatus({ status: null, section: 'Repair Completed' })).toBe('CLOSED');
    expect(effectiveStatus({ status: 'garbage', section: 'In Workshop' })).toBe('IN_WORKSHOP');
  });
});

describe('statusStamps', () => {
  it('IN_WORKSHOP keeps the first workshop-in date', () => {
    expect(statusStamps('REPORTED', 'IN_WORKSHOP')).toEqual({ set: ['date_in_workshop'], clear: [] });
  });

  it('CLOSED stamps cleared_at and the legacy repair_done_at', () => {
    expect(statusStamps('QC', 'CLOSED')).toEqual({ set: ['cleared_at', 'repair_done_at'], clear: [] });
  });

  it('reopening a CLOSED case clears the closure stamps like the legacy REOPEN', () => {
    expect(statusStamps('CLOSED', 'REPORTED')).toEqual({
      set: [],
      clear: ['cleared_at', 'repair_done_at', 'billed_at', 'mx_closed_at'],
    });
  });
});

describe('transitionPath', () => {
  it('walks the allowed moves one step at a time', async () => {
    const { transitionPath } = await import('./vocabulary');
    expect(transitionPath('UNDER_REPAIR', 'QC')).toEqual(['QC']);
    expect(transitionPath('IN_WORKSHOP', 'QC')).toEqual(['UNDER_REPAIR', 'QC']);
    expect(transitionPath('REPORTED', 'QC')).toEqual(['IN_WORKSHOP', 'UNDER_REPAIR', 'QC']);
    expect(transitionPath('TOWED', 'QC')).toEqual(['IN_WORKSHOP', 'UNDER_REPAIR', 'QC']);
    expect(transitionPath('QC', 'QC')).toEqual([]);
  });
});
