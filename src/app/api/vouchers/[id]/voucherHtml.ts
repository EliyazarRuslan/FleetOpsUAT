import { TENANT } from '@/lib/tenant';
import { statusLabelLegacy } from '@/lib/status/statusTone';

/** Everything the printed exchange voucher shows — no internal record ids. */
export interface VoucherData {
  refNo: string;
  issuedAt: Date;
  vehicle: { vehicleNumber: string; model: string | null; vehicleType: string | null };
  /** CCE display name (resolved from the code the Recoveries table shows). */
  cce: string;
  severity: string;
  urgency: string | null;
  summary: string;
  location: string | null;
  towRequired: boolean;
  towVendor: string | null;
  workshopName: string | null;
  reportedBy: string | null;
  reportedAt: Date;
  claimType: string | null;
  customerName: string | null;
  customerPhone: string | null;
  replacement: { vehicleNumber: string; model: string | null; status: string; notes: string | null } | null;
}

/** Same rule as the Recoveries table (caseCce): the case's CCE, else the vehicle's CCE owner. */
export function voucherCce(assignedCce: string | null | undefined, cceOwner: string | null | undefined): string {
  return assignedCce?.trim() || cceOwner?.trim() || '';
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** HTML-escape a value typed by a user (summary, names, notes). */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

const SG = { timeZone: 'Asia/Singapore' } as const;
const fmtDay = (d: Date) => d.toLocaleDateString('en-SG', { ...SG, day: 'numeric', month: 'long', year: 'numeric' });
const fmtClock = (d: Date) => d.toLocaleTimeString('en-SG', { ...SG, hour: '2-digit', minute: '2-digit', hour12: false });

/** One label/value row; blank values are dropped. `value` is escaped here. */
function row(label: string, value: string | null | undefined, strong = false): string {
  const text = value?.trim();
  if (!text) return '';
  return `<tr><td class="lbl">${label}</td><td${strong ? ' class="val"' : ''}>${escapeHtml(text)}</td></tr>`;
}

function caseTable(d: VoucherData): string {
  return [
    row('Vehicle', d.vehicle.vehicleNumber, true),
    row('Model', d.vehicle.model),
    row('Type', d.vehicle.vehicleType),
    row('CCE', d.cce),
    row('Urgency', statusLabelLegacy(d.urgency || d.severity)),
    row('Issue', d.summary, true),
    row('Location', d.location),
    row('Tow required', d.towRequired ? 'Yes' : 'No'),
    row('Tow vendor', d.towVendor),
    row('Workshop', d.workshopName),
    row('Reported by', d.reportedBy),
    row('Reported at', `${fmtDay(d.reportedAt)} ${fmtClock(d.reportedAt)}`),
    row('Claim type', d.claimType ? statusLabelLegacy(d.claimType) : null),
  ].join('');
}

function customerSection(d: VoucherData): string {
  if (!d.customerName?.trim()) return '';
  return `<h2>Customer information</h2><table>${row('Name', d.customerName, true)}${row('Phone', d.customerPhone)}</table>`;
}

function replacementSection(r: VoucherData['replacement']): string {
  if (!r) return '';
  return `<h2>Replacement vehicle</h2><table>${row('Replacement', r.vehicleNumber, true)}${row('Model', r.model)}${row('Status', statusLabelLegacy(r.status))}${row('Notes', r.notes)}</table>`;
}

/**
 * Printable exchange / recovery voucher. Every user-entered value is escaped;
 * the Print button and toolbar are hidden on paper. Styles and the Print
 * handler are external files: the strict CSP blocks inline style and handlers.
 */
export function renderVoucherHtml(d: VoucherData): string {
  const issued = `${fmtDay(d.issuedAt)} ${fmtClock(d.issuedAt)}`;
  const ref = escapeHtml(d.refNo);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vehicle exchange voucher — ${ref}</title>
<link rel="stylesheet" href="/voucher-print.css">
<script src="/voucher-print.js" defer></script>
</head>
<body>
  <div class="toolbar no-print"><button type="button" id="voucher-print">Print</button></div>
  <div class="header">
    <div class="logo">${escapeHtml(TENANT.tradingName)}<small>${escapeHtml(TENANT.productName)}</small></div>
    <div class="ref"><p class="num">${ref}</p><p>${issued}</p></div>
  </div>
  <h1>Vehicle exchange / recovery voucher</h1>
  <h2>Breakdown details</h2>
  <table>${caseTable(d)}</table>
  ${customerSection(d)}
  ${replacementSection(d.replacement)}
  <div class="sig-row">
    <div class="sig-block"><div class="sig-line">Customer signature</div></div>
    <div class="sig-block"><div class="sig-line">CCE / coordinator signature</div></div>
  </div>
  <div class="footer">Issued by ${escapeHtml(TENANT.tradingName)} on ${issued} · Reference ${ref}</div>
</body>
</html>`;
}
