import { describe, expect, it } from 'vitest';

import { PREOPEN_TEMPLATE } from './preopenTemplate';
import { VOUCHER_TEMPLATES } from './registry';
import { VOUCHER_TYPE_IDS } from './types';

const WHEELS = ['FL', 'FR', 'RL', 'RR', 'SP'] as const;
const section = (key: string) => PREOPEN_TEMPLATE.sections.find((s) => s.key === key);

describe('PREOPEN_TEMPLATE — registry invariants', () => {
  it('gives every section a title and at least one field', () => {
    expect(PREOPEN_TEMPLATE.sections.length).toBeGreaterThan(0);
    for (const s of PREOPEN_TEMPLATE.sections) {
      expect(s.title).not.toBe('');
      expect(s.fields.length, s.key).toBeGreaterThan(0);
    }
  });

  it('keeps field keys unique within a section', () => {
    for (const s of PREOPEN_TEMPLATE.sections) {
      const keys = s.fields.map((f) => f.key);
      expect(new Set(keys).size, s.key).toBe(keys.length);
    }
  });

  it('keeps section keys unique', () => {
    const keys = PREOPEN_TEMPLATE.sections.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('keeps signature slot keys unique across the template', () => {
    const keys = PREOPEN_TEMPLATE.sections.flatMap((s) => s.signatures.map((sig) => sig.key));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('gives selects at least two options and every selectDetail a detail label', () => {
    for (const s of PREOPEN_TEMPLATE.sections) {
      for (const f of s.fields) {
        if (f.kind === 'select' || f.kind === 'selectDetail') {
          expect(f.options?.length ?? 0, `${s.key}/${f.key}`).toBeGreaterThanOrEqual(2);
        }
        if (f.kind === 'selectDetail') expect(f.detailLabel, `${s.key}/${f.key}`).toBeTruthy();
      }
    }
  });

  it('uses safe section and field key shapes', () => {
    for (const s of PREOPEN_TEMPLATE.sections) {
      expect(s.key).toMatch(/^[a-z0-9][a-z0-9-]{0,59}$/);
      for (const f of s.fields) expect(f.key, `${s.key}/${f.key}`).toMatch(/^[A-Za-z][A-Za-z0-9]*$/);
    }
  });
});

describe('PREOPEN_TEMPLATE — pre-open specifics', () => {
  it('is the pre-open-check CHECKLIST template', () => {
    expect(PREOPEN_TEMPLATE.id).toBe('pre-open-check');
    expect(PREOPEN_TEMPLATE.category).toBe('CHECKLIST');
    expect(PREOPEN_TEMPLATE.shortTitle).toBe('Pre-Open Check');
  });

  it('lists the sections in the order of spec §3', () => {
    expect(PREOPEN_TEMPLATE.sections.map((s) => s.key)).toEqual([
      'bodywork', 'interior', 'tyres', 'kit', 'electrical', 'action-items',
    ]);
  });

  it('has exactly one condition: bodywork, CHECKLIST, PRIMARY, walk-around required', () => {
    const withCondition = PREOPEN_TEMPLATE.sections.filter((s) => s.condition);
    expect(withCondition.map((s) => s.key)).toEqual(['bodywork']);
    expect(withCondition[0].condition).toEqual({ role: 'CHECKLIST', vehicle: 'PRIMARY', walkaround: 'REQUIRED' });
  });

  it('puts the only signature slot on the bodywork section, so the condition locks on sign', () => {
    const slots = PREOPEN_TEMPLATE.sections.flatMap((s) => s.signatures.map((sig) => ({ section: s.key, ...sig })));
    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({ section: 'bodywork', key: 'preopen-staff', signer: 'STAFF', required: true });
  });

  it('prefills the plate', () => {
    const plate = section('bodywork')?.fields.find((f) => f.key === 'vehicleNumber');
    expect(plate).toMatchObject({ kind: 'text', prefill: 'vehicleNumber', required: true });
  });

  it('has DOT, tread and sidewall fields for every wheel', () => {
    const keys = section('tyres')?.fields.map((f) => f.key) ?? [];
    for (const w of WHEELS) {
      expect(keys).toEqual(expect.arrayContaining([`dot${w}`, `tread${w}`, `sidewall${w}`]));
    }
    const tyres = section('tyres')?.fields ?? [];
    expect(tyres.find((f) => f.key === 'dotFL')).toMatchObject({ kind: 'text', label: 'Front left DOT (WWYY)', half: true });
    expect(tyres.find((f) => f.key === 'treadSP')).toMatchObject({ kind: 'number', half: true });
    expect(tyres.find((f) => f.key === 'sidewallRR')).toMatchObject({ kind: 'select', options: ['OK', 'DAMAGED'] });
  });

  it('uses stable option codes for the interior, kit and electrical answers', () => {
    const opts = (s: string, f: string) => section(s)?.fields.find((x) => x.key === f)?.options;
    for (const f of ['seats', 'upholstery', 'roofLining', 'carpet', 'dashboard']) {
      expect(opts('interior', f)).toEqual(['OK', 'NEEDS_CLEANING', 'NEEDS_REFURB']);
    }
    expect(opts('interior', 'odour')).toEqual(['OK', 'NEEDS_TREATMENT']);
    for (const f of ['spareOrRepairKit', 'jack', 'wheelNutKey', 'warningTriangle']) {
      expect(opts('kit', f)).toEqual(['PRESENT', 'MISSING']);
    }
    for (const f of ['headlamps', 'indicators', 'brakeLights', 'interiorLights']) {
      expect(opts('electrical', f)).toEqual(['OK', 'FAULT']);
    }
    expect(opts('electrical', 'warningLights')).toEqual(['NONE', 'ON']);
    expect(opts('electrical', 'fluidLeak')).toEqual(['NONE', 'SEEN']);
    expect(opts('electrical', 'engineNoise')).toEqual(['NONE', 'SEEN']);
    expect(opts('bodywork', 'touchUp')).toEqual(['NO', 'YES']);
    expect(opts('bodywork', 'panelAlignment')).toEqual(['NO', 'YES']);
  });

  it('has five free-text action items', () => {
    expect(section('action-items')?.fields.map((f) => [f.key, f.kind])).toEqual(
      [1, 2, 3, 4, 5].map((n) => [`item${n}`, 'textarea']),
    );
  });

  it('is kept out of VOUCHER_TEMPLATES and VOUCHER_TYPE_IDS', () => {
    expect(VOUCHER_TEMPLATES.some((t) => t.id === PREOPEN_TEMPLATE.id)).toBe(false);
    expect(VOUCHER_TEMPLATES).toHaveLength(15);
    expect((VOUCHER_TYPE_IDS as readonly string[]).includes('pre-open-check')).toBe(false);
  });
});
