import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderVoucherHtml, voucherCce, type VoucherData } from './voucherHtml';

const base: VoucherData = {
  refNo: 'VCH-ABCD1234',
  issuedAt: new Date('2026-10-12T02:30:00Z'),
  vehicle: { vehicleNumber: 'SBA1234A', model: 'Toyota Hiace', vehicleType: 'Van' },
  cce: 'Shirleen Chiu',
  severity: 'HIGH',
  urgency: 'URGENT',
  summary: 'Engine overheating',
  location: 'Jurong West',
  towRequired: true,
  towVendor: 'ABC Towing',
  workshopName: null,
  reportedBy: 'Jane Tan',
  reportedAt: new Date('2026-10-12T01:00:00Z'),
  claimType: 'OWN_DAMAGE',
  customerName: 'Lee Ah Kow',
  customerPhone: '91234567',
  replacement: null,
};

describe('voucherCce', () => {
  it('prefers the case CCE over the vehicle owner, like the Recoveries table', () => {
    expect(voucherCce('SHIRLEENCHIUXY', 'MDSUHAIMI')).toBe('SHIRLEENCHIUXY');
    expect(voucherCce(null, 'MDSUHAIMI')).toBe('MDSUHAIMI');
    expect(voucherCce('  ', null)).toBe('');
  });
});

describe('renderVoucherHtml', () => {
  it('escapes every user-entered value', () => {
    const html = renderVoucherHtml({ ...base, summary: '<img src=x onerror=alert(1)>', customerName: 'A & "B"' });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('A &amp; &quot;B&quot;');
  });

  it('shows the resolved CCE name', () => {
    expect(renderVoucherHtml(base)).toContain('Shirleen Chiu');
  });

  it('never prints internal record ids', () => {
    const html = renderVoucherHtml(base);
    expect(html).not.toMatch(/Case:/);
    expect(html).toContain('VCH-ABCD1234');
  });

  it('has a Print button that hides itself on paper', () => {
    const html = renderVoucherHtml(base);
    expect(html).toMatch(/<div class="toolbar no-print"><button type="button" id="voucher-print">Print<\/button>/);
    expect(html).toContain('<script src="/voucher-print.js" defer></script>');
    const css = readFileSync('public/voucher-print.css', 'utf8');
    expect(css).toContain('@media print');
    expect(css).toMatch(/\.no-print\s*\{\s*display:\s*none/);
    expect(readFileSync('public/voucher-print.js', 'utf8')).toContain("getElementById('voucher-print')");
  });

  it('needs no inline style or event handler under the strict CSP', () => {
    const html = renderVoucherHtml(base);
    expect(html).toContain('<link rel="stylesheet" href="/voucher-print.css">');
    expect(html).not.toMatch(/<style\b|<[^>]*\s(?:style|on[a-z]+)\s*=/i);
  });

  it('spells out codes in sentence case', () => {
    const html = renderVoucherHtml({ ...base, replacement: { vehicleNumber: 'SBB1A', model: 'Corolla', status: 'PLANNED', notes: null } });
    expect(html).toContain('Own damage');
    expect(html).toContain('Urgent');
    expect(html).toContain('Planned');
    expect(html).not.toContain('OWN_DAMAGE');
  });

  it('drops empty optional rows', () => {
    const html = renderVoucherHtml({ ...base, customerName: null, customerPhone: null, towVendor: null });
    expect(html).not.toContain('Customer information');
    expect(html).not.toContain('Tow vendor');
  });
});
