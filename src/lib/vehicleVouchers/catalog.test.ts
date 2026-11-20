import { describe, expect, it } from 'vitest';
import { isPreopenTemplateId, lookupTemplate } from './catalog';
import { PREOPEN_TEMPLATE } from './preopenTemplate';
import { VOUCHER_TEMPLATES } from './registry';

describe('gated voucher template catalog', () => {
  it('lookupTemplate resolves the pre-open template whatever the flag says (existing records keep rendering)', () => {
    expect(lookupTemplate('pre-open-check')).toBe(PREOPEN_TEMPLATE);
  });

  it('lookupTemplate resolves registry templates and answers null for unknown ids', () => {
    expect(lookupTemplate('rental-st-passenger')).toBe(
      VOUCHER_TEMPLATES.find((t) => t.id === 'rental-st-passenger'),
    );
    expect(lookupTemplate('nope')).toBeNull();
    expect(lookupTemplate('')).toBeNull();
  });

  it('isPreopenTemplateId matches only the pre-open id', () => {
    expect(isPreopenTemplateId('pre-open-check')).toBe(true);
    expect(isPreopenTemplateId('Pre-Open-Check')).toBe(false);
    expect(isPreopenTemplateId('rental-st-passenger')).toBe(false);
  });

  it('the pre-open template is never part of the registry list', () => {
    expect(VOUCHER_TEMPLATES.some((t) => t.id === 'pre-open-check')).toBe(false);
  });
});
