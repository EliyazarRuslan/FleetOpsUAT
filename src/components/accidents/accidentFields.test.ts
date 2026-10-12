import { describe, expect, it } from 'vitest';
import { accidentCreateSchema } from '@/app/api/accidents/createSchema';
import { ACCIDENT_FIELDS, accidentCreateFields, legacyDateTimeToInput } from './accidentFields';

describe('accidentCreateFields', () => {
  const create = accidentCreateFields();
  it('only sends keys POST /api/accidents accepts', () => {
    const accepted = Object.keys(accidentCreateSchema.shape);
    for (const f of create) expect(accepted).toContain(f.key);
  });
  it('uses the same labels and order as the detail panel', () => {
    const detailOrder = ACCIDENT_FIELDS.filter((f) => f.create).map((f) => [f.key, f.label]);
    expect(create.map((f) => [f.key, f.label])).toEqual(detailOrder);
  });
  it('requires the plate and the claim type, with no claim default', () => {
    const claim = create.find((f) => f.key === 'claimType');
    expect(create.find((f) => f.key === 'vehicleNo')?.required).toBe(true);
    expect(claim?.required).toBe(true);
    expect(claim?.noDefault).toBe(true);
    expect(claim?.options?.[0]).toEqual({ value: 'OD', label: 'Own damage' });
  });
  it('stores the accident date in the legacy text shape', () => {
    const doa = create.find((f) => f.key === 'dateOfAccident');
    expect(doa?.type).toBe('datetime');
    expect(doa?.toPayload?.('2026-07-13T09:30')).toBe('13/07/2026 0930HRS');
  });
});

describe('legacyDateTimeToInput', () => {
  it('parses the stored "dd/mm/yyyy hhmmHRS" text back to a picker value', () => {
    expect(legacyDateTimeToInput('13/07/2026 0930HRS')).toBe('2026-07-13T09:30');
  });
  it('returns empty for text it cannot read', () => {
    expect(legacyDateTimeToInput('around 9am Monday')).toBe('');
    expect(legacyDateTimeToInput('')).toBe('');
  });
});
