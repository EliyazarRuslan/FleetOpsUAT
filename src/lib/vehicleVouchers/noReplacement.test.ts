import { describe, expect, it } from 'vitest';
import { getVoucherTemplate } from './registry';
import { isNoReplacementDecision, voucherTemplateOf } from './noReplacement';

describe('voucherTemplateOf — a job with no replacement vehicle', () => {
  const exchange = getVoucherTemplate('exchange-commercial');

  it('leaves the exchange form’s replacement stages (Form 2) out, keeping details and the customer car', () => {
    const trimmed = voucherTemplateOf(exchange, { noReplacement: true });
    expect(trimmed.sections.map((s) => s.key)).toEqual(['details', 'cust-in', 'cust-out']);
    expect(trimmed.sections.some((s) => s.group === 'Form 2 · Replacement vehicle')).toBe(false);
    expect(trimmed.id).toBe(exchange.id);
  });

  it('the same trimmed copy every time (stable for hooks keyed on the template)', () => {
    expect(voucherTemplateOf(exchange, { noReplacement: true })).toBe(voucherTemplateOf(exchange, { noReplacement: true }));
  });

  it('untouched: a job with a replacement, no flag, a rental form, or no template', () => {
    expect(voucherTemplateOf(exchange, { noReplacement: false })).toBe(exchange);
    expect(voucherTemplateOf(exchange, {})).toBe(exchange);
    expect(voucherTemplateOf(exchange, null)).toBe(exchange);
    const rental = getVoucherTemplate('rental-st-passenger');
    expect(voucherTemplateOf(rental, { noReplacement: true })).toBe(rental);
    expect(voucherTemplateOf(null, { noReplacement: true })).toBeNull();
  });

  it('only an explicit None decision counts', () => {
    expect(isNoReplacementDecision('NONE')).toBe(true);
    expect(isNoReplacementDecision(' none ')).toBe(true);
    expect(isNoReplacementDecision('NEEDED')).toBe(false);
    expect(isNoReplacementDecision(null)).toBe(false);
    expect(isNoReplacementDecision('')).toBe(false);
  });
});
