import { describe, expect, it } from 'vitest';
import { isPreopenTemplateId, lookupTemplate, offeredTemplates } from './catalog';
import { PREOPEN_TEMPLATE } from './preopenTemplate';
import { VOUCHER_TEMPLATES } from './registry';

describe('gated voucher template catalog', () => {
  it('lookupTemplate resolves the pre-open template whatever the flag says (existing records keep rendering)', () => {
    expect(lookupTemplate('pre-open-check')).toBe(PREOPEN_TEMPLATE);
  });

  it('lookupTemplate resolves registry templates and answers null for unknown ids', () => {
    expect(lookupTemplate('ccr-st-rental-passenger')).toBe(
      VOUCHER_TEMPLATES.find((t) => t.id === 'ccr-st-rental-passenger'),
    );
    expect(lookupTemplate('nope')).toBeNull();
    expect(lookupTemplate('')).toBeNull();
  });

  it('isPreopenTemplateId matches only the pre-open id', () => {
    expect(isPreopenTemplateId('pre-open-check')).toBe(true);
    expect(isPreopenTemplateId('Pre-Open-Check')).toBe(false);
    expect(isPreopenTemplateId('ccr-st-rental-passenger')).toBe(false);
  });

  it('offeredTemplates(false) is exactly today’s list; (true) appends the pre-open', () => {
    expect(offeredTemplates(false)).toEqual(VOUCHER_TEMPLATES);
    expect(offeredTemplates(false)).toBe(VOUCHER_TEMPLATES);
    const on = offeredTemplates(true);
    expect(on).toHaveLength(VOUCHER_TEMPLATES.length + 1);
    expect(on.slice(0, -1)).toEqual(VOUCHER_TEMPLATES);
    expect(on.at(-1)).toBe(PREOPEN_TEMPLATE);
    expect(VOUCHER_TEMPLATES.some((t) => t.id === 'pre-open-check')).toBe(false);
  });
});
