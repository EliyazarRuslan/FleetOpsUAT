import { describe, expect, it } from 'vitest';

import { VOUCHER_TEMPLATES, getVoucherTemplate, voucherFieldValueKey } from './registry';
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
