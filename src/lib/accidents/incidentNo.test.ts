import { describe, expect, it } from 'vitest';
import { formatIncidentNo, parseIncidentNo } from './incidentNo';

describe('incident numbers', () => {
  it('formats ACC-YYYY-NNNNN, zero padded', () => {
    expect(formatIncidentNo(2026, 1)).toBe('ACC-2026-00001');
    expect(formatIncidentNo(2026, 12345)).toBe('ACC-2026-12345');
  });

  it('rejects out-of-range input instead of producing a malformed id', () => {
    expect(() => formatIncidentNo(2026, 0)).toThrow();
    expect(() => formatIncidentNo(2026, 100000)).toThrow();
    expect(() => formatIncidentNo(99, 1)).toThrow();
    expect(() => formatIncidentNo(2026, 1.5)).toThrow();
  });

  it('parses its own output and nothing else', () => {
    expect(parseIncidentNo('ACC-2026-00042')).toEqual({ year: 2026, seq: 42 });
    expect(parseIncidentNo(' acc-2026-00042 ')).toEqual({ year: 2026, seq: 42 });
    expect(parseIncidentNo('ACC-2026-0042')).toBeNull();
    expect(parseIncidentNo('ACC-2026-00000')).toBeNull();
    expect(parseIncidentNo('MX-2026-00042')).toBeNull();
  });
});
