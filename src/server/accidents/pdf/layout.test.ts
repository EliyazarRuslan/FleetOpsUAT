import { describe, expect, it } from 'vitest';
import { fullForm } from '@/lib/accidents/__fixtures__/sasForm';
import { sasSignSchema } from '@/lib/accidents/sasForm';
import { buildSasLayout, maskSasNrics, type LayoutInput } from './layout';

const input = (over: Partial<LayoutInput> = {}): LayoutInput => ({
  form: sasSignSchema.parse({
    ...fullForm(),
    insured: { registeredOwner: 'Goldbell Car Rental', claiming: 'THIRD_PARTY', workshopName: 'ABC Motor', coverage: 'TPFT' },
    checklist: { companyStampNeeded: true, remarks: 'Stamp at office' },
  }),
  incidentNo: 'ACC-2026-00007', vehicleNo: 'SBA1234A', reportId: 'cabc123',
  signatures: { formSha256: 'f'.repeat(64), entries: [
    { role: 'DRIVER', url: '/uploads/breakdown-photos/unlinked/mu/d.png', sha256: 'a'.repeat(64), signedAt: '2026-10-23T01:00:00.000Z' },
    { role: 'WITNESS', name: 'Ahmad', signedAt: '2026-10-23T01:00:00.000Z' },
  ] },
  signedAt: new Date('2026-10-23T01:00:00Z'), attachmentCounts: { PHOTO: 3, IC_DL: 1 },
  ...over,
});

const rows = (l: ReturnType<typeof buildSasLayout>) => Object.fromEntries(l.blocks.flatMap((b) => b.rows.map(([k, v]) => [`${b.title}|${k}`, v])));

describe('buildSasLayout', () => {
  it('prints the full NRICs (insurer copy) and every paper section in order', () => {
    const l = buildSasLayout(input());
    const r = rows(l);
    expect(r['Information of driver|NRIC of driver']).toBe('S1234567D');
    expect(r['Details of third party (1)|NRIC of driver']).toBe('T1234567J');
    expect(l.blocks.map((b) => b.title)).toEqual([
      'Accident', 'Information of insured', 'Information of driver', 'Information of accident',
      'Details of third party (1)', 'Details of injured person (1)', 'Checklist',
    ]);
  });

  it('uses the paper wording for choices and yes/no follow-ups', () => {
    const r = rows(buildSasLayout(input()));
    expect(r['Information of accident|Weather conditions']).toBe('Raining');
    expect(r['Information of accident|Any injury']).toBe('Yes · Injured conveyed by ambulance: No');
    expect(r['Information of insured|Are you claiming?']).toBe('Third party · Workshop: ABC Motor');
    expect(r['Information of insured|Type of coverage']).toBe('Third party fire & theft');
    expect(r['Information of driver|Date of birth']).toBe('14 Mar 1985');
    expect(r['Checklist|Photos provided / taken by workshop']).toBe('3 files attached');
    expect(r['Checklist|Company stamp needed?']).toBe('Yes');
  });

  it('a blank insured block prints blank', () => {
    const r = rows(buildSasLayout(input({ form: sasSignSchema.parse(fullForm()) })));
    expect(r['Information of insured|Name of registered owner']).toBe('');
    expect(r['Information of insured|Policy number']).toBe('');
  });

  it('signature slots: policyholder blank, driver image, CCR witness name; integrity line carries the form hash', () => {
    const l = buildSasLayout(input());
    expect(l.signatures.map((x) => [x.url !== null, x.name])).toEqual([[false, ''], [true, ''], [false, 'Ahmad']]);
    expect(l.integrity).toContain('f'.repeat(64));
    expect(l.ref).toBe('ACC-2026-00007');
  });
});

describe('masked variant', () => {
  it('masks the driver, passengers, third parties and injured; says so on the subline', () => {
    const base = input();
    const l = buildSasLayout({ ...base, form: maskSasNrics(base.form), variant: 'MASKED' });
    const r = rows(l);
    expect(r['Information of driver|NRIC of driver']).toBe('S****567D');
    expect(r['Details of third party (1)|NRIC of driver']).toBe('T****567J');
    expect(JSON.stringify(l)).not.toContain('S1234567D');
    expect(JSON.stringify(l)).not.toContain('T1234567J');
    expect(l.subline).toMatch(/NRICs masked/);
  });
});
