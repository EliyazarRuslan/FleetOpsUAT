import { TENANT } from '@/lib/tenant';
import { statusLabel } from '@/lib/status/statusTone';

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

const STYLE = `
  @page { size: A4; margin: 20mm; }
  body { font-family: 'Segoe UI', system-ui, sans-serif; color: #1c1c1e; margin: 0; padding: 40px; }
  .toolbar { display: flex; justify-content: flex-end; margin-bottom: 16px; }
  .toolbar button { font: inherit; font-size: 14px; font-weight: 600; padding: 8px 18px; border-radius: 8px; border: 0; background: #f5a623; color: #1c1c1e; cursor: pointer; }
  .toolbar button:focus-visible { outline: 2px solid #1c1c1e; outline-offset: 2px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1c1c1e; padding-bottom: 16px; margin-bottom: 24px; }
  .logo { font-size: 20px; font-weight: 700; }
  .logo small { display: block; font-size: 12px; color: #666; font-weight: 400; margin-top: 4px; }
  .ref { text-align: right; }
  .ref p { margin: 0; font-size: 12px; color: #666; }
  .ref .num { font-size: 16px; font-weight: 700; color: #1c1c1e; }
  h1 { font-size: 22px; margin: 0 0 24px; }
  h2 { font-size: 18px; margin: 24px 0 12px; border-bottom: 1px solid #e8e0d8; padding-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  td { padding: 8px 0; font-size: 14px; border-bottom: 1px solid #f3f4f6; vertical-align: top; }
  td.lbl { width: 180px; color: #555; }
  td.val { font-weight: 600; }
  .sig-row { display: flex; gap: 40px; margin-top: 48px; }
  .sig-block { flex: 1; }
  .sig-line { border-top: 1px solid #1c1c1e; margin-top: 60px; padding-top: 8px; font-size: 12px; color: #666; }
  .footer { margin-top: 40px; text-align: center; font-size: 12px; color: #888; border-top: 1px solid #e8e0d8; padding-top: 12px; }
  @media print { body { padding: 0; } .no-print { display: none; } }
`;

function caseTable(d: VoucherData): string {
  return [
    row('Vehicle', d.vehicle.vehicleNumber, true),
    row('Model', d.vehicle.model),
    row('Type', d.vehicle.vehicleType),
    row('CCE', d.cce),
    row('Urgency', statusLabel(d.urgency || d.severity)),
    row('Issue', d.summary, true),
    row('Location', d.location),
    row('Tow required', d.towRequired ? 'Yes' : 'No'),
    row('Tow vendor', d.towVendor),
    row('Workshop', d.workshopName),
    row('Reported by', d.reportedBy),
    row('Reported at', `${fmtDay(d.reportedAt)} ${fmtClock(d.reportedAt)}`),
    row('Claim type', d.claimType ? statusLabel(d.claimType) : null),
  ].join('');
}

function customerSection(d: VoucherData): string {
  if (!d.customerName?.trim()) return '';
  return `<h2>Customer information</h2><table>${row('Name', d.customerName, true)}${row('Phone', d.customerPhone)}</table>`;
}

function replacementSection(r: VoucherData['replacement']): string {
  if (!r) return '';
  return `<h2>Replacement vehicle</h2><table>${row('Replacement', r.vehicleNumber, true)}${row('Model', r.model)}${row('Status', statusLabel(r.status))}${row('Notes', r.notes)}</table>`;
}

/**
 * Printable exchange / recovery voucher. Every user-entered value is escaped;
 * the Print button and toolbar are hidden on paper.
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
<style>${STYLE}</style>
</head>
<body>
  <div class="toolbar no-print"><button type="button" onclick="window.print()">Print</button></div>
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
