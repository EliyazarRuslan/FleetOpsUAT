import { describe, expect, it } from 'vitest';
import { approvedSignatureSql } from './signature';

describe('approvedSignatureSql', () => {
  it('window form is the group form with OVER () after each of the five aggregates', () => {
    const group = approvedSignatureSql('group');
    const win = approvedSignatureSql('window');
    expect(win.split(' OVER ()')).toHaveLength(6);
    expect(win.replaceAll(' OVER ()', '')).toBe(group);
  });

  it('casts both sums to DECIMAL(14,2) in either form', () => {
    for (const form of ['group', 'window'] as const) {
      expect(approvedSignatureSql(form).match(/DECIMAL\(14,2\)/g)).toHaveLength(2);
    }
  });

  it('is a pipe-joined CONCAT over the quotations alias', () => {
    const s = approvedSignatureSql('group');
    expect(s).toContain("CONCAT(COUNT(*), '|'");
    expect(s).toContain('MAX(q.id)');
    expect(s).toContain('SUM(q.revision)');
  });
});
