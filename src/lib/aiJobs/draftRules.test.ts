import { describe, expect, it } from 'vitest';
import { isTickable, laneFromWords, matchListItem, missingRequired, slotForTime, MAX_DRAFT_ROWS } from './draftRules';

describe('slotForTime', () => {
  it('puts a time before 11:30 in the 09:30 slot', () => {
    expect(slotForTime('07:00')).toBe('0930');
    expect(slotForTime('09:00')).toBe('0930');
    expect(slotForTime('11:00')).toBe('0930');
  });

  it('puts 11:30 to 13:29 in the 11:30 slot', () => {
    expect(slotForTime('11:30')).toBe('1130');
    expect(slotForTime('13:00')).toBe('1130');
  });

  it('puts 13:30 or later in the 13:30 slot', () => {
    expect(slotForTime('13:30')).toBe('1330');
    expect(slotForTime('17:00')).toBe('1330');
  });
});

describe('laneFromWords', () => {
  it('reads lane names, labels and day parts', () => {
    expect(laneFromWords('wait list')).toBe('WAITLIST');
    expect(laneFromWords('Waitlist')).toBe('WAITLIST');
    expect(laneFromWords('Afternoon')).toBe('1330');
    expect(laneFromWords('morning')).toBe('0930');
    expect(laneFromWords('11:30')).toBe('1130');
    expect(laneFromWords('1330')).toBe('1330');
    expect(laneFromWords('safekeeping')).toBe('SAFEKEEPING');
    expect(laneFromWords('self drive')).toBe('TEST_DRIVE');
    expect(laneFromWords('Test Drive')).toBe('TEST_DRIVE');
    expect(laneFromWords('breakdown')).toBe('BREAKDOWN');
    expect(laneFromWords('Open Rental lane')).toBeNull();
    expect(laneFromWords('OPEN_RENTAL')).toBe('OPEN_RENTAL');
    expect(laneFromWords('CLOSE_RENTAL')).toBe('CLOSE_RENTAL');
  });

  it('never offers the legacy combined rental lane', () => {
    expect(laneFromWords('Open / Close Rental')).toBeNull();
    expect(laneFromWords('RETURNS')).toBeNull();
  });

  it('returns null for unknown or empty words', () => {
    expect(laneFromWords('')).toBeNull();
    expect(laneFromWords('whenever')).toBeNull();
  });
});

describe('matchListItem', () => {
  it('matches exact, then ignoring case and spacing', () => {
    expect(matchListItem('Servicing', ['Servicing'])).toBe('Servicing');
    expect(matchListItem('returning of vehicle', ['Returning of Vehicle'])).toBe('Returning of Vehicle');
    expect(matchListItem('  servicing ', ['Servicing'])).toBe('Servicing');
    expect(matchListItem('bring  back to hq', ['Bring Back To HQ'])).toBe('Bring Back To HQ');
  });

  it('returns null when nothing matches', () => {
    expect(matchListItem('oil change', ['Servicing'])).toBeNull();
    expect(matchListItem('', ['Servicing'])).toBeNull();
  });
});

describe('missingRequired', () => {
  const base = { vehicleNumber: 'SNR995T', replacementDecision: 'NONE' as const, date: '2026-12-09', timeSlot: '0930' as const, workshop: '', scope: 'Servicing' };

  it('lists the form labels that are missing', () => {
    expect(missingRequired({ ...base, replacementDecision: '' })).toEqual(['Replacement vehicle']);
    expect(missingRequired({ ...base, vehicleNumber: '', date: '', timeSlot: '', scope: '' })).toEqual([
      'Vehicle plate',
      'Date',
      'Time slot',
      'Workshop and job scope',
    ]);
  });

  it('accepts a workshop or a scope on its own', () => {
    expect(missingRequired(base)).toEqual([]);
    expect(missingRequired({ ...base, scope: '', workshop: 'AMK' })).toEqual([]);
  });
});

describe('isTickable', () => {
  it('lets ready and warn rows be created', () => {
    expect(isTickable('ready')).toBe(true);
    expect(isTickable('warn')).toBe(true);
    expect(isTickable('needs')).toBe(false);
    expect(isTickable('blocked')).toBe(false);
    expect(isTickable('override')).toBe(false);
  });
});

it('caps a draft at 20 rows', () => {
  expect(MAX_DRAFT_ROWS).toBe(20);
});
