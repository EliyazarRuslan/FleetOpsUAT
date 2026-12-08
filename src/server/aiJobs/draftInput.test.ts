import { describe, expect, it } from 'vitest';
import { parseDraftInput } from './draftInput';

const row = (over: Record<string, unknown> = {}) => ({ plate: 'SNR995T', date: '2026-12-09', ...over });

describe('parseDraftInput', () => {
  it('accepts rows and trims strings', () => {
    const r = parseDraftInput({ rows: [row({ scope: '  Servicing ', replacement: 'yes' })] });
    expect(r).toEqual({ ok: true, rows: [expect.objectContaining({ plate: 'SNR995T', scope: 'Servicing', replacement: 'yes' })] });
  });

  it('rejects missing or non-array rows', () => {
    expect(parseDraftInput({})).toMatchObject({ ok: false });
    expect(parseDraftInput({ rows: 'SNR995T' })).toMatchObject({ ok: false });
    expect(parseDraftInput(null)).toMatchObject({ ok: false });
    expect(parseDraftInput({ rows: [] })).toMatchObject({ ok: false });
  });

  it('rejects more than 20 rows with a clear message', () => {
    const rows = Array.from({ length: 21 }, () => row());
    expect(parseDraftInput({ rows })).toEqual({ ok: false, error: 'Up to 20 jobs per message' });
  });

  it('caps long text instead of failing', () => {
    const r = parseDraftInput({ rows: [row({ remarks: 'x'.repeat(900), plate: 'S'.repeat(40) })] });
    if (!r.ok) throw new Error(r.error);
    expect(r.rows[0].remarks).toHaveLength(500);
    expect(r.rows[0].plate).toHaveLength(20);
  });

  it('coerces numbers to strings and drops unknown replacement words', () => {
    const r = parseDraftInput({ rows: [row({ time: 900, replacement: 'maybe' })] });
    if (!r.ok) throw new Error(r.error);
    expect(r.rows[0].time).toBe('900');
    expect(r.rows[0].replacement).toBeUndefined();
  });
});
