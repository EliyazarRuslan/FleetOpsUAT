import { describe, it, expect } from 'vitest';
import {
  assignReasonSchema,
  encodeReplacementReason,
  parseReplacementReason,
  replacementReasonCodeSchema,
  REASON_NOTE_MAX,
} from '../replacementReasons';

describe('replacementReasonCodeSchema', () => {
  it('accepts every code in the vocabulary', () => {
    for (const code of ['BREAKDOWN', 'ACCIDENT', 'SERVICING', 'CUSTOMER_REJECTED', 'OTHER']) {
      expect(replacementReasonCodeSchema.safeParse(code).success).toBe(true);
    }
  });

  it('rejects retired, lowercased and made-up codes', () => {
    for (const bad of ['SWAP', 'breakdown', 'BREAKDOWN ', '', 'DROP TABLE']) {
      expect(replacementReasonCodeSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe('assignReasonSchema', () => {
  it('allows an omitted reason so legacy and scripted assigns still work', () => {
    expect(assignReasonSchema.safeParse({}).success).toBe(true);
  });

  it('accepts a plain code with no note', () => {
    expect(assignReasonSchema.safeParse({ reasonCode: 'SERVICING' }).success).toBe(true);
  });

  it('requires a note when the code is OTHER', () => {
    const result = assignReasonSchema.safeParse({ reasonCode: 'OTHER' });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0].path).toEqual(['reasonNote']);
  });

  it('accepts OTHER once a note is supplied', () => {
    expect(assignReasonSchema.safeParse({ reasonCode: 'OTHER', reasonNote: 'aircon fault' }).success).toBe(true);
  });

  it('rejects a note longer than the column can hold', () => {
    const tooLong = { reasonCode: 'OTHER' as const, reasonNote: 'x'.repeat(REASON_NOTE_MAX + 1) };
    expect(assignReasonSchema.safeParse(tooLong).success).toBe(false);
  });
});

describe('encodeReplacementReason', () => {
  it('stores a bare code when there is no note to carry', () => {
    expect(encodeReplacementReason('BREAKDOWN')).toBe('BREAKDOWN');
    expect(encodeReplacementReason('ACCIDENT', '  ')).toBe('ACCIDENT');
  });

  it('appends free text only for OTHER', () => {
    expect(encodeReplacementReason('OTHER', 'aircon fault')).toBe('OTHER: aircon fault');
    expect(encodeReplacementReason('SERVICING', 'ignored')).toBe('SERVICING');
  });

  it('returns null when no reason was chosen', () => {
    expect(encodeReplacementReason(null)).toBeNull();
    expect(encodeReplacementReason(undefined)).toBeNull();
  });

  it('truncates a note to the column budget', () => {
    const encoded = encodeReplacementReason('OTHER', 'y'.repeat(REASON_NOTE_MAX + 50));
    expect(encoded).toBe(`OTHER: ${'y'.repeat(REASON_NOTE_MAX)}`);
  });
});

describe('parseReplacementReason', () => {
  it('renders an em dash for rows that never recorded a reason', () => {
    for (const empty of [null, undefined, '', '   ']) {
      expect(parseReplacementReason(empty)).toEqual({ code: null, note: null, label: '—' });
    }
  });

  it('round-trips an encoded OTHER note', () => {
    const parsed = parseReplacementReason(encodeReplacementReason('OTHER', 'aircon fault'));
    expect(parsed).toEqual({ code: 'OTHER', note: 'aircon fault', label: 'Other — aircon fault' });
  });

  it('labels a bare code', () => {
    expect(parseReplacementReason('CUSTOMER_REJECTED')).toEqual({
      code: 'CUSTOMER_REJECTED',
      note: null,
      label: 'Customer rejected',
    });
  });

  it('surfaces a retired or unknown value as written', () => {
    expect(parseReplacementReason('SWAP')).toEqual({ code: null, note: 'SWAP', label: 'SWAP' });
    expect(parseReplacementReason('cust asked')).toEqual({
      code: null,
      note: 'cust asked',
      label: 'cust asked',
    });
  });

  it('tolerates stray casing and whitespace around a code', () => {
    expect(parseReplacementReason('  breakdown  ').code).toBe('BREAKDOWN');
    expect(parseReplacementReason('other:  spare needed ').note).toBe('spare needed');
  });
});
