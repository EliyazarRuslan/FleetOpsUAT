import { describe, it, expect } from 'vitest';
import {
  actionTone,
  dayKey,
  fieldLabel,
  formatDayHeading,
  formatTime,
  humanizeKey,
  moduleLabel,
  shortRecordId,
} from './auditLabels';

describe('moduleLabel', () => {
  it('resolves a catalog module to its access-control label', () => {
    expect(moduleLabel('detailing')).toBe('Command Center');
    expect(moduleLabel('fleet-listing')).toBe('Fleet Listing');
  });

  it('humanizes a module the catalog does not know', () => {
    expect(moduleLabel('legacy-thing')).toBe('Legacy thing');
  });

  it('labels a missing module as System', () => {
    expect(moduleLabel(null)).toBe('System');
  });
});

describe('fieldLabel', () => {
  it('prefers the label defined on the row-s own module', () => {
    expect(fieldLabel('detailing', 'jobPic')).toBe('Job PIC');
    expect(fieldLabel('fleet-listing', 'cceOwner')).toBe('CCE');
  });

  it('falls back across modules when the field is not on this one', () => {
    expect(fieldLabel('some-unknown-module', 'jobPic')).toBe('Job PIC');
  });

  it('humanizes an uncatalogued field key', () => {
    expect(fieldLabel('detailing', 'someNewColumn')).toBe('Some new column');
  });
});

describe('humanizeKey', () => {
  it.each([
    ['workshopScopes', 'Workshop scopes'],
    ['record_table', 'Record table'],
    ['fleet-listing', 'Fleet listing'],
    ['status', 'Status'],
  ])('%s → %s', (input, expected) => {
    expect(humanizeKey(input)).toBe(expected);
  });
});

describe('actionTone', () => {
  it('maps the three writer actions to StatusBadge tones', () => {
    expect(actionTone('CREATE')).toBe('success');
    expect(actionTone('UPDATE')).toBe('warning');
    expect(actionTone('DELETE')).toBe('danger');
  });

  it('falls back to neutral for anything unexpected', () => {
    expect(actionTone('MERGE')).toBe('neutral');
  });
});

it('shows audit events to the second on the Singapore clock', () => {
  expect(formatTime('2026-09-08T16:05:09Z')).toBe('00:05:09');
  expect(formatTime('1900-01-01T00:00:00Z')).toBe('—');
  expect(formatTime('nonsense')).toBe('—');
});

describe('formatDayHeading', () => {
  // Instants are pinned to Singapore time rather than built from local
  // components, so the day boundaries under test hold on any CI timezone.
  const now = new Date('2026-07-29T14:00:00+08:00');

  it('names the current and previous calendar day', () => {
    expect(formatDayHeading('2026-07-29T09:00:00+08:00', now)).toBe('Today');
    expect(formatDayHeading('2026-07-28T23:00:00+08:00', now)).toBe('Yesterday');
  });

  it('dates anything older', () => {
    expect(formatDayHeading('2026-07-27T09:00:00+08:00', now)).toMatch(/27 Jul 2026/);
  });

  it('buckets an early-morning SGT event into the Singapore day, not the UTC one', () => {
    // 00:30 SGT on the 29th is still 28 Jul in UTC.
    expect(formatDayHeading('2026-07-29T00:30:00+08:00', now)).toBe('Today');
  });

  it('does not throw on a bad timestamp', () => {
    expect(formatDayHeading('nonsense', now)).toBe('Unknown date');
  });
});

describe('dayKey', () => {
  it('groups two times on the same Singapore calendar day', () => {
    // 01:00 SGT falls on the previous UTC day — both must still bucket to the 29th.
    expect(dayKey('2026-07-29T01:00:00+08:00')).toBe(dayKey('2026-07-29T23:00:00+08:00'));
  });

  it('separates adjacent days', () => {
    expect(dayKey('2026-07-29T23:00:00+08:00')).not.toBe(dayKey('2026-07-30T01:00:00+08:00'));
  });

  it('keys by the Singapore date', () => {
    expect(dayKey('2026-07-29T01:00:00+08:00')).toBe('2026-07-29');
  });
});

describe('shortRecordId', () => {
  it('stubs a long cuid but keeps both ends', () => {
    expect(shortRecordId('ckz1a2b3c4d5e6f7g8')).toBe('ckz1a2…f7g8');
  });

  it('leaves a short id intact', () => {
    expect(shortRecordId('12345')).toBe('12345');
  });

  it('renders a dash when there is no record id', () => {
    expect(shortRecordId(null)).toBe('—');
  });
});
