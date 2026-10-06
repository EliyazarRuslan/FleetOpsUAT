// Finance-group modules. Money fields (DECIMAL(12,2) SGD) get explicit
// field entries so amount edits are grantable per role.
import type { AccessModule } from './types';

export const FINANCE_MODULES: AccessModule[] = [
  { module: 'vouchers', label: 'Vouchers', group: 'finance', navHref: '/vouchers', fields: [
    { key: 'type', label: 'Type' }, { key: 'amount', label: 'Amount (SGD)' },
    { key: 'customerCode', label: 'Customer Code' }, { key: 'customerName', label: 'Customer Name' },
    { key: 'vehicleId', label: 'Vehicle ID' }, { key: 'validUntil', label: 'Valid Until' },
    { key: 'breakdownId', label: 'Breakdown ID' }, { key: 'jobId', label: 'Job ID' },
    { key: 'notes', label: 'Notes' },
  ], actions: [
    { key: 'issue', label: 'Issue Voucher', sensitive: true },
    { key: 'send', label: 'Send' },
    { key: 'redeem', label: 'Redeem', sensitive: true },
    { key: 'void', label: 'Void', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'customer-charges', label: 'Customer Charges', group: 'finance', navHref: '/customer-charges', fields: [
    { key: 'customerCode', label: 'Customer Code' }, { key: 'customerName', label: 'Customer Name' },
    { key: 'vehicleNumber', label: 'Vehicle Number' }, { key: 'chargeType', label: 'Charge Type' },
    { key: 'description', label: 'Description' }, { key: 'amount', label: 'Amount (SGD)' },
    { key: 'taxAmount', label: 'Tax Amount (SGD)' }, { key: 'dueDate', label: 'Due Date' },
    { key: 'claimAmountOverride', label: 'Claim Amount Override (SGD)' },
  ], actions: [
    { key: 'send', label: 'Send / Resend' },
    { key: 'mark-paid', label: 'Mark Paid', sensitive: true },
    { key: 'waive', label: 'Waive', sensitive: true },
    { key: 'dispute', label: 'Dispute', sensitive: true },
    { key: 'claim-approve', label: 'Approve Claim', sensitive: true },
    { key: 'claim-reject', label: 'Reject Claim', sensitive: true },
    { key: 'claim-promote', label: 'Promote Claim to Charge', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'customer-bills', label: 'Customer Bills', group: 'finance', navHref: '/customer-bills', fields: [
    { key: 'customerCode', label: 'Customer Code' }, { key: 'customerName', label: 'Customer Name' },
    { key: 'billDate', label: 'Bill Date' }, { key: 'notes', label: 'Notes' },
    { key: 'lineQty', label: 'Line Qty' }, { key: 'lineUnitPrice', label: 'Line Unit Price (SGD)' },
    { key: 'lineDescription', label: 'Line Description' },
  ], actions: [
    { key: 'add-lines', label: 'Add Claim Lines', sensitive: true },
    { key: 'submit', label: 'Submit for Approval', sensitive: true },
    { key: 'mark-billed', label: 'Mark Billed', sensitive: true },
    { key: 'mark-paid', label: 'Mark Paid', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'quotations', label: 'Quotations', group: 'finance', navHref: '/quotations', fields: [
    { key: 'customerName', label: 'Customer Name' }, { key: 'customerCode', label: 'Customer Code' },
    { key: 'vehicleRegno', label: 'Vehicle Reg No' }, { key: 'woNum', label: 'WO Number' },
    { key: 'validUntil', label: 'Valid Until' }, { key: 'notes', label: 'Notes' },
    { key: 'lineItemType', label: 'Line Item Type' }, { key: 'lineDescription', label: 'Line Description' },
    { key: 'lineQuantity', label: 'Line Quantity' }, { key: 'lineUnitPrice', label: 'Line Unit Price (SGD)' },
  ], actions: [
    { key: 'approve', label: 'Approve', sensitive: true },
    { key: 'reject', label: 'Reject', sensitive: true },
    { key: 'portal-link', label: 'Issue Portal Link', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'incentives', label: 'Incentives', group: 'finance', navHref: '/incentives', fields: [], actions: [
    { key: 'ccr-approve', label: 'Approve CCR Claim', sensitive: true },
    { key: 'ccr-reject', label: 'Reject CCR Claim', sensitive: true },
    { key: 'ccr-amend', label: 'Amend CCR Claim', sensitive: true },
    { key: 'srt-approve', label: 'Approve SRT Claim', sensitive: true },
    { key: 'srt-reject', label: 'Reject SRT Claim', sensitive: true },
    { key: 'ledger-approve', label: 'Approve Ledger Entry', sensitive: true },
    { key: 'ledger-reject', label: 'Reject Ledger Entry', sensitive: true },
    { key: 'ledger-paid', label: 'Mark Ledger Paid', sensitive: true },
    { key: 'timesheet-edit', label: 'Edit Timesheet Figures', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
];
