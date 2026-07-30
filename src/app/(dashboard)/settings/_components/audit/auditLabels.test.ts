import { describe, it, expect } from 'vitest';
import {
  actionTone,
  dayKey,
  fieldLabel,
  formatDayHeading,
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

describe('formatDayHeading', () => {
  const now = new Date(2026, 6, 29, 14, 0, 0); // 29 Jul 2026, local

  it('names the current and previous calendar day', () => {
    expect(formatDayHeading(new Date(2026, 6, 29, 9, 0, 0).toISOString(), now)).toBe('Today');
    expect(formatDayHeading(new Date(2026, 6, 28, 23, 0, 0).toISOString(), now)).toBe('Yesterday');
  });

  it('dates anything older', () => {
    expect(formatDayHeading(new Date(2026, 6, 27, 9, 0, 0).toISOString(), now)).toMatch(/27 Jul 2026/);
  });

  it('does not throw on a bad timestamp', () => {
    expect(formatDayHeading('nonsense', now)).toBe('Unknown date');
  });
});

describe('dayKey', () => {
  it('groups two times on the same calendar day', () => {
    const a = new Date(2026, 6, 29, 1, 0, 0).toISOString();
    const b = new Date(2026, 6, 29, 23, 0, 0).toISOString();
    expect(dayKey(a)).toBe(dayKey(b));
  });

  it('separates adjacent days', () => {
    const a = new Date(2026, 6, 29, 23, 0, 0).toISOString();
    const b = new Date(2026, 6, 30, 1, 0, 0).toISOString();
    expect(dayKey(a)).not.toBe(dayKey(b));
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
