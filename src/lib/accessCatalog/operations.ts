// Operations-group modules. Field keys mirror each route's accepted body
// keys; sweep agents adding filterEditableFields to a route must keep the
// matching module entry here in sync.
import type { AccessModule } from './types';

export const OPERATIONS_MODULES: AccessModule[] = [
  { module: 'maintenance', label: 'Preventive Maintenance', group: 'operations', navHref: '/maintenance', fields: [], actions: [
    { key: 'configure', label: 'Configure Maintenance Plans', sensitive: true },
    { key: 'mileage', label: 'Record Mileage', sensitive: true },
    { key: 'schedule', label: 'Schedule Maintenance', sensitive: true },
    { key: 'complete', label: 'Record Completion', sensitive: true },
  ]},
  { module: 'call-intakes', label: 'Call Intakes', group: 'operations', navHref: '/call-intakes', fields: [
    { key: 'channel', label: 'Channel' }, { key: 'vehicleNumber', label: 'Vehicle Number' },
    { key: 'customerName', label: 'Customer Name' }, { key: 'customerCode', label: 'Customer Code' },
    { key: 'customerPhone', label: 'Customer Phone' }, { key: 'summary', label: 'Summary' },
    { key: 'classification', label: 'Classification' }, { key: 'urgency', label: 'Urgency' },
  ], actions: [
    { key: 'classify', label: 'Classify / Reclassify' },
    { key: 'route-downstream', label: 'Route Downstream', sensitive: true },
    { key: 'close', label: 'Close Intake', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'cce-followups', label: 'CCE Follow-ups', group: 'operations', navHref: '/cce-followups', fields: [
    { key: 'reason', label: 'Reason' }, { key: 'dueAt', label: 'Due At' },
    { key: 'jobId', label: 'Job ID' }, { key: 'breakdownId', label: 'Breakdown ID' },
    { key: 'customerCode', label: 'Customer Code' }, { key: 'notes', label: 'Notes' },
    { key: 'cceUserId', label: 'Assigned CCE' },
  ], actions: [
    { key: 'done', label: 'Mark Done' },
    { key: 'cancel', label: 'Cancel Follow-up', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'my-approvals', label: 'My Approvals', group: 'operations', navHref: '/my-approvals', fields: [], actions: [
    // approve/reject stay per-instance via the workflow engine
    // (canActOnInstance); no blanket action grant on purpose.
  ]},
  { module: 'recoveries', label: 'Recoveries', group: 'operations', navHref: '/recoveries', fields: [
    { key: 'vehicleNumber', label: 'Vehicle Number' }, { key: 'severity', label: 'Severity' },
    { key: 'location', label: 'Location' }, { key: 'towVendor', label: 'Tow Vendor' },
    { key: 'summary', label: 'Summary' }, { key: 'customerPhone', label: 'Customer Phone' },
    { key: 'towRequired', label: 'Tow Required' }, { key: 'status', label: 'Status' },
  ], actions: [
    { key: 'dispatch', label: 'Dispatch to Mobile', sensitive: true },
    { key: 'tow-dispatch', label: 'Tow Dispatch', sensitive: true },
    { key: 'runner-link', label: 'Send Runner Link' },
    { key: 'close-case', label: 'Close Case', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'workshop', label: 'Workshop', group: 'operations', navHref: '/workshop', fields: [
    { key: 'vehicleNumber', label: 'Vehicle Number' }, { key: 'workshopName', label: 'Workshop' },
    { key: 'jobDescription', label: 'Job Description' }, { key: 'estimatedReadyAt', label: 'Est. Ready' },
    { key: 'nextWorkshopJob', label: 'Next Job' }, { key: 'status', label: 'Status' },
  ], actions: [
    { key: 'check-in', label: 'Check In' },
    { key: 'status-change', label: 'Status Transitions' },
    { key: 'customer-update', label: 'WhatsApp Customer Update' },
    { key: 'submit-quotation', label: 'Submit Quotation', sensitive: true },
    { key: 'decide-quotation', label: 'Approve/Reject Quotation', sensitive: true },
    { key: 'export', label: 'Export' },
    // Workshop → Vendors: create / reset / deactivate vendor portal logins.
    { key: 'vendors:manage-users', label: 'Manage vendor portal users', sensitive: true },
    // Quotation review: per-line customer markup (×1.3 / ×1.5) on vendor quotes.
    { key: 'quotation:set-markup', label: 'Set customer markup', sensitive: true },
    { key: 'quotation:send-customer', label: 'Email quotation to customer', sensitive: true },
  ]},
  { module: 'recovery-completed', label: 'Recovery Completed', group: 'operations', navHref: '/recovery-completed', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
  { module: 'job-completed', label: 'Job Completed', group: 'operations', navHref: '/job-completed', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
  { module: 'repair-completed', label: 'Repair Completed', group: 'operations', navHref: '/repair-completed', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
  { module: 'wash-jobs', label: 'Wash Jobs', group: 'operations', navHref: '/wash-jobs', fields: [
    { key: 'vehicleNumber', label: 'Vehicle Number' }, { key: 'washVendor', label: 'Wash Vendor' },
    { key: 'notes', label: 'Notes' }, { key: 'status', label: 'Status' },
  ], actions: [
    { key: 'export', label: 'Export' },
  ]},
  { module: 'lta-inspections', label: 'LTA Inspections', group: 'operations', navHref: '/lta-inspections', fields: [
    { key: 'status', label: 'Status' }, { key: 'remarks', label: 'Remarks' },
    { key: 'inspectionOpenDate', label: 'Inspection Open Date' }, { key: 'inspectionDueDate', label: 'Inspection Due Date' },
    { key: 'roadTaxExpiry', label: 'Road Tax Expiry' }, { key: 'svcDaysLeft', label: 'SVC Days Left' },
  ], actions: [
    { key: 'upload-document', label: 'Upload Document' },
    { key: 'delete-document', label: 'Delete Document', sensitive: true },
    { key: 'test-drive', label: 'Log Test Drive' },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'inspections', label: 'Inspections', group: 'operations', navHref: '/inspections', fields: [
    { key: 'mileage', label: 'Mileage' }, { key: 'fuelLevel', label: 'Fuel Level' },
    { key: 'checklist', label: 'Checklist' }, { key: 'smell', label: 'Smell' },
    { key: 'cleanlinessInterior', label: 'Cleanliness Interior' }, { key: 'cleanlinessExterior', label: 'Cleanliness Exterior' },
    { key: 'notes', label: 'Notes' }, { key: 'damages', label: 'Damages' },
    { key: 'photos', label: 'Photos' }, { key: 'signatures', label: 'Signatures' },
  ], actions: [
    { key: 'submit', label: 'Submit Inspection', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'traffic', label: 'Traffic', group: 'operations', navHref: '/traffic', fields: [
    { key: 'status', label: 'Job Status' },
  ], actions: [
    { key: 'export', label: 'Export' },
  ]},
  { module: 'open-rentals', label: 'Open Rentals', group: 'operations', navHref: '/open-rentals', fields: [
    { key: 'mileage', label: 'Mileage' }, { key: 'fuelLevel', label: 'Fuel Level' },
    { key: 'checklist', label: 'Checklist' }, { key: 'notes', label: 'Notes' },
    { key: 'issueVoucher', label: 'Issue Voucher' }, { key: 'voucherType', label: 'Voucher Type' },
    { key: 'voucherAmount', label: 'Voucher Amount (SGD)' },
  ], actions: [
    { key: 'assign-sales', label: 'Assign Sales Exec' },
    { key: 'accept', label: 'Accept Job', sensitive: true },
    { key: 'check-out', label: 'Confirm Check Out', sensitive: true },
    { key: 'exchange', label: 'Record Exchange', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'close-rentals', label: 'Close Rentals', group: 'operations', navHref: '/close-rentals', fields: [
    { key: 'mileage', label: 'Mileage' }, { key: 'fuelLevel', label: 'Fuel Level' },
    { key: 'checklist', label: 'Checklist' }, { key: 'notes', label: 'Notes' },
    { key: 'issueVoucher', label: 'Issue Voucher' }, { key: 'voucherType', label: 'Voucher Type' },
    { key: 'voucherAmount', label: 'Voucher Amount (SGD)' },
  ], actions: [
    { key: 'check-in', label: 'Confirm Check In / Close Rental', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'self-collect', label: 'Self-Collect', group: 'operations', navHref: '/self-collect', fields: [], actions: [
    { key: 'ready', label: 'Mark Ready' },
    { key: 'picked', label: 'Customer Picked Up' },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'bookings', label: 'Bookings', group: 'operations', navHref: '/bookings', fields: [
    { key: 'vehicleNumber', label: 'Vehicle Number' }, { key: 'customerName', label: 'Customer Name' },
    { key: 'customerCode', label: 'Customer Code' }, { key: 'dailyRate', label: 'Daily Rate (SGD)' },
    { key: 'startDate', label: 'Start Date' }, { key: 'endDate', label: 'End Date' },
    { key: 'bookingNotes', label: 'Notes' }, { key: 'status', label: 'Status' },
  ], actions: [
    { key: 'confirm', label: 'Confirm' }, { key: 'activate', label: 'Activate', sensitive: true },
    { key: 'complete', label: 'Complete' }, { key: 'cancel', label: 'Cancel', sensitive: true },
    { key: 'edit', label: 'Edit job' }, { key: 'delete', label: 'Delete job', sensitive: true },
    { key: 'charges', label: 'Edit job charges' },
    { key: 'invoice', label: 'Create Maximo invoice', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'limousine', label: 'Limousine', group: 'operations', navHref: '/limousine', fields: [
    { key: 'prefix', label: 'Prefix' }, { key: 'firstName', label: 'First Name' },
    { key: 'lastName', label: 'Last Name' }, { key: 'companyName', label: 'Company Name' },
    { key: 'address', label: 'Address' }, { key: 'postalCode', label: 'Zip/Postal Code' },
    { key: 'country', label: 'Country' }, { key: 'officePhone', label: 'Office Phone' },
    { key: 'cellularPhone', label: 'Cellular Phone' }, { key: 'accountEmail', label: 'Account Email' },
    { key: 'billingTerm', label: 'Billing Term' },
  ], actions: [
    { key: 'create-account', label: 'Create Account' },
    { key: 'create-job', label: 'Create Job' },
    { key: 'rates', label: 'Edit Rates' },
    { key: 'mx-customer', label: 'Edit Maximo customer number', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
  // Management Dashboard — one module per tab so Access Control can grant a
  // single band (e.g. Daily Jobs to CCE) without opening the whole page.
  // Replaces the retired dashboards-* modules (2026-09-04).
  { module: 'mgmt-dash-jobs', label: 'Management Dashboard · Daily Jobs', group: 'operations', navHref: '/management-dashboard', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
  { module: 'mgmt-dash-cce', label: 'Management Dashboard · CCE Productivity', group: 'operations', navHref: '/management-dashboard', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
  { module: 'mgmt-dash-incentives', label: 'Management Dashboard · Incentives', group: 'operations', navHref: '/management-dashboard', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
  { module: 'mgmt-dash-crew', label: 'Management Dashboard · Crew Performance', group: 'operations', navHref: '/management-dashboard', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
];
