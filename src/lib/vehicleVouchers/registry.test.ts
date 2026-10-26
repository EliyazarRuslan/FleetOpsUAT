import { describe, expect, it } from 'vitest';

import { VOUCHER_TEMPLATES, getVoucherTemplate, voucherFieldValueKey, withDamageBillingFields } from './registry';
import { VOUCHER_TYPE_IDS, type VoucherTypeId } from './types';

describe('VOUCHER_TEMPLATES', () => {
  it('registers all 9 voucher types in declared order', () => {
    expect(VOUCHER_TEMPLATES).toHaveLength(9);
    expect(VOUCHER_TEMPLATES.map((t) => t.id)).toEqual(VOUCHER_TYPE_IDS);
  });

  it('has unique template ids', () => {
    const ids = VOUCHER_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every template at least one section, and every section a title', () => {
    for (const template of VOUCHER_TEMPLATES) {
      expect(template.sections.length).toBeGreaterThan(0);
      for (const section of template.sections) {
        expect(section.key).not.toBe('');
        expect(section.title).not.toBe('');
        expect(section.fields.length).toBeGreaterThan(0);
      }
    }
  });

  it('keeps field keys unique within a section', () => {
    for (const template of VOUCHER_TEMPLATES) {
      for (const section of template.sections) {
        const keys = section.fields.map((f) => f.key);
        expect(new Set(keys).size, `${template.id}/${section.key}`).toBe(keys.length);
      }
    }
  });

  it('keeps signature slot keys unique across each template', () => {
    for (const template of VOUCHER_TEMPLATES) {
      const keys = template.sections.flatMap((s) => s.signatures.map((sig) => sig.key));
      expect(new Set(keys).size, template.id).toBe(keys.length);
    }
  });

  it('gives every select/selectDetail field at least two options', () => {
    for (const template of VOUCHER_TEMPLATES) {
      for (const section of template.sections) {
        for (const field of section.fields) {
          if (field.kind === 'select' || field.kind === 'selectDetail') {
            expect(field.options?.length ?? 0, `${template.id}/${section.key}/${field.key}`)
              .toBeGreaterThanOrEqual(2);
          }
          if (field.kind === 'selectDetail') {
            expect(field.detailLabel, `${template.id}/${section.key}/${field.key}`).toBeTruthy();
          }
        }
      }
    }
  });

  it('does not share field objects between the open and close sections', () => {
    const template = getVoucherTemplate('ccr-st-rental-commercial');
    const [open, close] = template.sections;
    expect(open.fields.some((f) => close.fields.includes(f))).toBe(false);
  });
});

describe('getVoucherTemplate', () => {
  it('returns the template for every registered id', () => {
    for (const id of VOUCHER_TYPE_IDS) {
      expect(getVoucherTemplate(id).id).toBe(id);
    }
  });

  it('throws on an unknown id', () => {
    expect(() => getVoucherTemplate('not-a-voucher' as VoucherTypeId)).toThrow(
      /Unknown voucher template/,
    );
  });
});

describe('voucherFieldValueKey', () => {
  it('joins section and field with a dot', () => {
    expect(voucherFieldValueKey('open', 'mileageOut')).toBe('open.mileageOut');
  });
});

describe('section condition specs (spec §4)', () => {
  const conditionMap = (id: VoucherTypeId) =>
    Object.fromEntries(getVoucherTemplate(id).sections.filter((s) => s.condition).map((s) => [s.key, s.condition]));

  it.each(['ccr-st-rental-commercial', 'ccr-st-rental-passenger', 'ccr-lt-rental-commercial', 'ccr-lt-rental-passenger'] as const)(
    '%s: open CHECK_OUT, close CHECK_IN with open baseline',
    (id) => {
      expect(conditionMap(id)).toEqual({
        open: { role: 'CHECK_OUT', vehicle: 'PRIMARY' },
        close: { role: 'CHECK_IN', vehicle: 'PRIMARY', baselineFrom: 'open' },
      });
    },
  );

  it.each(['swop-commercial', 'swop-passenger'] as const)('%s: customer CHECK_IN, replacement CHECK_OUT', (id) => {
    expect(conditionMap(id)).toEqual({
      'customer-vehicle': { role: 'CHECK_IN', vehicle: 'PRIMARY' },
      'replacement-vehicle': { role: 'CHECK_OUT', vehicle: 'REPLACEMENT' },
    });
  });

  it.each(['cce-checklist-van', 'cce-checklist-passenger'] as const)('%s: vehicle CHECKLIST', (id) => {
    expect(conditionMap(id)).toEqual({ vehicle: { role: 'CHECKLIST', vehicle: 'PRIMARY' } });
  });

  it('spare key has no condition', () => {
    expect(conditionMap('spare-key-undertaking')).toEqual({});
  });

  it('baselineFrom always names a section in the same template', () => {
    for (const t of VOUCHER_TEMPLATES) {
      const keys = new Set(t.sections.map((s) => s.key));
      for (const s of t.sections) if (s.condition?.baselineFrom) expect(keys.has(s.condition.baselineFrom)).toBe(true);
    }
  });
});

describe('withDamageBillingFields (warning lights, damage billing)', () => {
  it('off: the very same template object — nothing changes', () => {
    for (const t of VOUCHER_TEMPLATES) expect(withDamageBillingFields(t, false)).toBe(t);
  });

  it('on: a rental Close leg gains "Warning Lights on Dashboard" NONE / ON with a note, appended last', () => {
    const base = getVoucherTemplate('ccr-st-rental-commercial');
    const t = withDamageBillingFields(base, true);
    const close = t.sections.find((s) => s.key === 'close')!;
    const baseClose = base.sections.find((s) => s.key === 'close')!;
    expect(close.fields.slice(0, -1)).toEqual(baseClose.fields);
    expect(close.fields.at(-1)).toEqual({
      key: 'warningLights', label: 'Warning Lights on Dashboard', kind: 'selectDetail', options: ['NONE', 'ON'], detailLabel: 'Which lights',
    });
    expect(t.sections.find((s) => s.key === 'open')!.fields).toEqual(base.sections.find((s) => s.key === 'open')!.fields);
    expect(baseClose.fields.some((f) => f.key === 'warningLights')).toBe(false);
    expect(withDamageBillingFields(t, true)).toEqual(t);
  });

  it('on: non-rental templates are untouched', () => {
    for (const t of VOUCHER_TEMPLATES.filter((x) => x.category !== 'RENTAL')) expect(withDamageBillingFields(t, true)).toBe(t);
  });
});
