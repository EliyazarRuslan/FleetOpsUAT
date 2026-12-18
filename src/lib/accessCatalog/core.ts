// Core-group modules: Command Center (detailing), Fleet tabs, Accidents,
// Vehicle Availability & Replacement, Customers.
// Field keys MUST mirror each route's EDITABLE_FIELDS / accepted body keys —
// a key missing here is super_admin-only forever (deny-by-default).
import type { AccessModule } from './types';

export const CORE_MODULES: AccessModule[] = [
  // Mirrors EDITABLE_FIELDS in src/app/api/detailing/route.ts, plus slotOrder
  // (PATCH /api/detailing/reorder — also allowed by the Time Slot grant).
  { module: 'detailing', label: 'Command Center', group: 'core', navHref: '/command-center', fields: [
    { key: 'jobPic', label: 'Job PIC' }, { key: 'status', label: 'Status' }, { key: 'jobScope', label: 'Job Scope' },
    { key: 'remarks', label: 'Remarks' }, { key: 'vehReplRemarks', label: 'Veh Repl Remarks' },
    { key: 'jobDate', label: 'Reschedule Date' }, { key: 'timeSlot', label: 'Time Slot' },
    { key: 'slotOrder', label: 'Slot Run Order' },
    { key: 'workshopScopes', label: 'Workshop & Scope' }, { key: 'jobType', label: 'Job Type' },
    { key: 'username', label: 'Customer Name' }, { key: 'contactNumber', label: 'Contact Number' },
    { key: 'vehicleNumber', label: 'Vehicle Number' }, { key: 'vehicleModel', label: 'Vehicle Model' },
    { key: 'agreementNo', label: 'Agreement' },
    { key: 'replacementVehicle', label: 'Replacement Vehicle' }, { key: 'replacementVehicleModel', label: 'Replacement Model' },
    { key: 'backToBack', label: 'Back To Back' }, { key: 'company', label: 'Company' },
    { key: 'address', label: 'Address' }, { key: 'jobTime', label: 'Job Time' },
    { key: 'sendToWorkshop', label: 'Send To Workshop' }, { key: 'pickUpBy', label: 'Pick Up By' },
    { key: 'retBy', label: 'Return By' }, { key: 'rplVehLocation', label: 'RPL Veh Location' },
    { key: 'userEmail', label: 'User Email' }, { key: 'detailId', label: 'Detail ID' },
    { key: 'jobTiming', label: 'Job Timing' }, { key: 'taskStatus', label: 'Task Status' },
    { key: 'pitstopOrderId', label: 'Pitstop Order ID' },
  ], actions: [
    { key: 'dispatch', label: 'Dispatch to Mobile' },
    { key: 'runner-reassign', label: 'Reassign CCR/SRT' },
    { key: 'row-actions', label: 'Row Actions (scope/CCR/failed)' },
    { key: 'upload-attachment', label: 'Upload Attachments' },
    { key: 'delete-attachment', label: 'Delete Attachments', sensitive: true },
    { key: 'void-agreement', label: 'Void Signed Agreements', sensitive: true },
    { key: 'failed-accident', label: 'Failed → Accident', sensitive: true },
    { key: 'approve-reopen', label: 'Approve Reopen', sensitive: true },
    { key: 'reopen-cancelled', label: 'Reopen Cancelled Job', sensitive: true },
    { key: 'manage-slots', label: 'Manage Slot Capacity', sensitive: true },
    { key: 'promote-past-cutoff', label: 'Promote Past Slot Cutoff', sensitive: true },
    { key: 'authorize-early-start', label: 'Early Job $25 (Traffic)', sensitive: true },
    { key: 'back-to-back-close', label: 'Back-To-Back: Replacement Collected Separately', sensitive: true },
    { key: 'back-to-back-undo', label: 'Back-To-Back: Undo', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
  // Union of src/app/api/fleet/route.ts EDITABLE_FIELDS (incl. Keys card).
  { module: 'fleet-listing', label: 'Fleet Listing', group: 'core', navHref: '/fleet', fields: [
    { key: 'cceOwner', label: 'CCE' }, { key: 'backupCce', label: 'Backup CCE' }, { key: 'workshop', label: 'Workshop' },
    { key: 'vepInstall', label: 'VEP Install' }, { key: 'dpsFmp', label: 'FMP' }, { key: 'remarks1', label: 'Internal Remarks' },
    { key: 'remarks2', label: 'Remarks 2' }, { key: 'userRemarks', label: 'User Remarks' },
    { key: 'warrantyRemarks', label: 'Warranty' }, { key: 'transportCharges', label: 'Transport Charges' },
    { key: 'picContract', label: 'PIC Contract' }, { key: 'ltaArranged', label: 'LTA Arranged' },
    { key: 'servicingAppBooked', label: 'SVC Booked' }, { key: 'servicingCannotMiss', label: 'SVC Cannot Miss' },
    { key: 'accidentTo', label: 'Accident To' }, { key: 'accidentRepair', label: 'Accident Repair' },
    { key: 'towingVendor', label: 'Towing Vendor' }, { key: 'towPhone', label: 'Tow Phone' },
    { key: 'ltaOpenDate', label: 'LTA Open Date' }, { key: 'ltaDueDate', label: 'LTA Due Date' },
    { key: 'avpDueDate', label: 'AVP Due Date' }, { key: 'keysTotal', label: 'Keys Total' },
    { key: 'keysHanded', label: 'Keys Handed' }, { key: 'datePassKey', label: 'Date Pass Key' },
    { key: 'dateReturnKey', label: 'Date Return Key' }, { key: 'keyRemarks', label: 'Key Remarks' },
    { key: 'keysMissing', label: 'Keys Missing' },
    // Written only by PATCH /api/fleet/[id]/servicing (gated by correct-servicing).
    { key: 'lastServicingMileage', label: 'Last Servicing Mileage' },
    { key: 'lastServicingDate', label: 'Last Servicing Date' },
  ], actions: [
    { key: 'status-change', label: 'Change Vehicle Status', sensitive: true },
    { key: 'correct-servicing', label: 'Correct Last Servicing', sensitive: true },
    { key: 'override', label: 'Override Status', sensitive: true },
    { key: 'vehicle-return', label: 'Vehicle Return', sensitive: true },
    { key: 'report-recovery', label: 'Report Recovery Job' },
    { key: 'create-job', label: 'Create Non-Recovery Job' },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'lta', label: 'Fleet · LTA Inspections', group: 'core', navHref: '/fleet', fields: [
    { key: 'status', label: 'Status' }, { key: 'daysLeft', label: 'Days Left' },
    { key: 'svcDaysLeft', label: 'SVC Days Left' }, { key: 'roadTaxExpiry', label: 'Road Tax Expiry' },
    { key: 'inspectionOpenDate', label: 'Inspection Open Date' }, { key: 'remarks', label: 'Remarks' },
  ], actions: []},
  { module: 'vep', label: 'Fleet · VEP', group: 'core', navHref: '/fleet', fields: [
    { key: 'jpjStatus', label: 'JPJ Status' }, { key: 'needInstall', label: 'Need Install' },
    { key: 'arrangeDate', label: 'Arrange Date' }, { key: 'remarks', label: 'Remarks' },
    { key: 'vepStatus', label: 'VEP Status' }, { key: 'tagStatus', label: 'Tag Status' },
    { key: 'vehicleType', label: 'Vehicle Type' }, { key: 'paymentDate', label: 'Payment Date' },
    { key: 'expiryDate', label: 'Expiry Date' },
  ], actions: []},
  // src/app/api/fleet/my-vep/route.ts — previously absent from the catalog.
  { module: 'my-vep', label: 'Fleet · MY VEP', group: 'core', navHref: '/fleet', fields: [
    { key: 'type', label: 'Type' }, { key: 'ownerCategory', label: 'Owner Category' },
    { key: 'status', label: 'Status' }, { key: 'vepStatus', label: 'VEP Status' },
    { key: 'paymentDate', label: 'Payment Date' }, { key: 'expiryDate', label: 'Expiry Date' },
  ], actions: []},
  { module: 'obu', label: 'Fleet · OBU', group: 'core', navHref: '/fleet', fields: [
    { key: 'obuLabel', label: 'OBU Label' }, { key: 'installDate', label: 'Install Date' },
    { key: 'installedBy', label: 'Installed By' }, { key: 'location', label: 'Location' },
    { key: 'sortStatus', label: 'Sort Status' }, { key: 'arrangeDate', label: 'Arrange Date' },
    { key: 'cashCardReceived', label: 'Cash Card Received' },
  ], actions: []},
  { module: 'car-track', label: 'Fleet · Car Track', group: 'core', navHref: '/fleet', fields: [
    { key: 'company', label: 'Company' }, { key: 'contractEnd', label: 'Contract End' },
    { key: 'contractState', label: 'Contract State' }, { key: 'clientName', label: 'Client Name' },
    { key: 'anniversaryDate', label: 'Anniversary Date' }, { key: 'remarks', label: 'Remarks' },
  ], actions: []},
  { module: 'avp', label: 'Fleet · AVP', group: 'core', navHref: '/fleet', fields: [
    { key: 'customer', label: 'Customer' }, { key: 'avpDue', label: 'AVP Due' },
    { key: 'daysTodue', label: 'Days To Due' }, { key: 'vetaInstall', label: 'VETA Install' },
    { key: 'cce', label: 'CCE' }, { key: 'action', label: 'Action' }, { key: 'remarks', label: 'Remarks' },
  ], actions: []},
  { module: 'recalls', label: 'Fleet · Vehicle Recalls', group: 'core', navHref: '/fleet', fields: [
    { key: 'model', label: 'Model' }, { key: 'recallDate', label: 'Recall Date' },
    { key: 'details', label: 'Details' }, { key: 'cce', label: 'CCE' },
    { key: 'appointmentBooked', label: 'Appointment Booked' }, { key: 'remarks', label: 'Remarks' },
  ], actions: []},
  { module: 'cce-assignment', label: 'Fleet · CCE Assignment', group: 'core', navHref: '/fleet', fields: [
    { key: 'cceCustomer', label: 'CCE Customer' }, { key: 'backupCce', label: 'Backup CCE' },
    { key: 'towingVendor', label: 'Towing Vendor' }, { key: 'towPhone', label: 'Tow Phone' },
    { key: 'transportCode', label: 'Transport Code' }, { key: 'conditions', label: 'Conditions' },
    { key: 'customerName', label: 'Customer Name' },
  ], actions: []},
  { module: 'fmp', label: 'Fleet · FMP Servicing', group: 'core', navHref: '/fleet', fields: [
    { key: 'workshopFmp', label: 'Workshop FMP' }, { key: 'intervalMonths', label: 'Interval (Months)' },
    { key: 'intervalKm', label: 'Interval (KM)' }, { key: 'nextServiceDate', label: 'Next Service Date' },
    { key: 'cce', label: 'CCE' }, { key: 'cannotMiss', label: 'Cannot Miss' }, { key: 'remarks', label: 'Remarks' },
  ], actions: []},
  // src/app/api/fleet/vehicle-keys/route.ts — previously absent from the catalog.
  { module: 'vehicle-keys', label: 'Fleet · Vehicle Keys', group: 'core', navHref: '/fleet', fields: [
    { key: 'remoteKey', label: 'Remote Key' }, { key: 'manualKey', label: 'Manual Key' },
    { key: 'digitalKey', label: 'Digital Key' }, { key: 'pressRemote', label: 'Press Remote' },
    { key: 'pressManual', label: 'Press Manual' }, { key: 'missingKey', label: 'Missing Key' },
    { key: 'remarks', label: 'Remarks' },
  ], actions: []},
  // Union of /api/fleet/accidents and /api/accidents EDITABLE_FIELDS (both
  // enforce module 'accidents') — keep in sync with both routes.
  { module: 'accidents', label: 'Accidents', group: 'core', navHref: '/accidents', fields: [
    { key: 'cce', label: 'CCE' }, { key: 'claimType', label: 'Claim Type' }, { key: 'workshop', label: 'Workshop' },
    { key: 'description', label: 'Description' }, { key: 'remarks', label: 'Remarks' }, { key: 'mxStatus', label: 'MX Status' },
    { key: 'section', label: 'Group Transfer' }, { key: 'excessAmount', label: 'Excess Amount' },
    { key: 'mxAccidentNo', label: 'MX Accident No' }, { key: 'orderId', label: 'Order ID' },
    { key: 'vehicleModel', label: 'Vehicle Model' }, { key: 'dateOfAccident', label: 'Accident Date' },
    { key: 'reportingDate', label: 'Reporting Date' }, { key: 'cxInvoiceNo', label: 'CX Invoice No' },
    { key: 'undertakingLetter', label: 'Undertaking Letter' }, { key: 'repairRemarks', label: 'Repair Remarks' },
    { key: 'actionFollowUp', label: 'Action Follow Up' }, { key: 'estReadyDate', label: 'Est Ready Date' },
    { key: 'dateInWs', label: 'Date In WS' }, { key: 'dateReturn', label: 'Date Return' },
    { key: 'tpInsurance', label: 'TP Insurance' }, { key: 'userDriver', label: 'User/Driver' },
    { key: 'customer', label: 'Customer' }, { key: 'sale', label: 'Sale' },
    { key: 'estReady', label: 'Est Ready' }, { key: 'reasonLongRepair', label: 'Reason Long Repair' },
    { key: 'surveyorGivenDay', label: 'Surveyor Given Day' }, { key: 'towingClaimTp', label: 'Towing Claim TP' },
    { key: 'tmExcess', label: 'TM Excess' }, { key: 'customerOdExcess', label: 'Customer OD Excess' },
    { key: 'customerTpExcess', label: 'Customer TP Excess' }, { key: 'salesperson', label: 'Salesperson' },
    { key: 'customerCode', label: 'Customer Code' }, { key: 'thirdPartyExcess', label: 'Third Party Excess' },
    { key: 'odExcess', label: 'OD Excess' }, { key: 'malaysiaExcess', label: 'Malaysia Excess' },
    { key: 'windscreenExcess', label: 'Windscreen Excess' },
  ], actions: [
    { key: 'mark-repair-done', label: 'Mark Repair Done', sensitive: true },
    { key: 'mark-billed', label: 'Mark Billed', sensitive: true },
    { key: 'close-mx', label: 'Close MX', sensitive: true },
    { key: 'reopen', label: 'Reopen', sensitive: true },
    // Accident management (spec 2026-10-23 §9) — grants: scripts/seed-accident-management-permissions.ts
    { key: 'report-create', label: 'Create / Sign Accident Statement' },
    { key: 'report-void', label: 'Void Accident Statement', sensitive: true },
    { key: 'set-status', label: 'Change Incident Status', sensitive: true },
    { key: 'edit-costs', label: 'Edit Accident Costs', sensitive: true },
    { key: 'reveal-nric', label: 'Reveal NRIC', sensitive: true },
    { key: 'override-hold', label: 'Override Accident Booking Hold', sensitive: true },
    { key: 'email-report', label: 'Email Accident Statement' },
    { key: 'edit-case', label: 'Edit Incident Case Details', sensitive: true },
    { key: 'export', label: 'Export Accident Incidents' },
  ]},
  // Union of api/vehicle-availability and api/fleet/replacements EDITABLE_FIELDS.
  { module: 'vehicle-availability', label: 'Vehicle Availability & Replacement', group: 'core', navHref: '/replacements', fields: [
    { key: 'status', label: 'Status' }, { key: 'category', label: 'Category' },
    { key: 'remarks', label: 'Remarks' }, { key: 'newRemarks', label: 'New Remarks' },
    { key: 'mileage', label: 'Mileage' }, { key: 'customer', label: 'Customer' },
    { key: 'company', label: 'Company' }, { key: 'sales', label: 'Sales' },
    { key: 'dateOut', label: 'Date Out' }, { key: 'daysOut', label: 'Days Out' },
    { key: 'dateReadyToReturn', label: 'Ready To Return Date' }, { key: 'location', label: 'Location' },
    { key: 'ordDate', label: 'ORD Date' }, { key: 'ord', label: 'ORD' },
    { key: 'vepInstall', label: 'VEP Install' }, { key: 'contractEndDate', label: 'Contract End' },
    { key: 'allocation', label: 'Allocation' }, { key: 'obuUnit', label: 'OBU Unit' },
    { key: 'vehicle', label: 'Vehicle No' }, { key: 'makeModel', label: 'Make & Model' },
    { key: 'colour', label: 'Colour' }, { key: 'carParkLocation', label: 'Car Park Location' },
    { key: 'carParkDriver', label: 'Car Park Driver' }, { key: 'inCarCamera', label: 'In-Car Camera' },
    { key: 'ownership', label: 'Ownership' }, { key: 'replacementReason', label: 'Replacement Reason' },
    { key: 'le', label: 'LE' }, { key: 'reservationDate', label: 'Reservation Date' },
    { key: 'testDriveDate', label: 'Test Drive Date' }, { key: 'rollOutDate', label: 'Roll Out Date' },
    { key: 'rentalPeriodSt', label: 'Rental Period (ST)' }, { key: 'rentalPeriodLt', label: 'Rental Period (LT)' },
    { key: 'replacementFor', label: 'Replacement For' },
  ], actions: [
    { key: 'assign-replacement', label: 'Assign Replacement' },
    { key: 'unassign-replacement', label: 'Remove Replacement', sensitive: true },
    { key: 'move', label: 'Move Between Registers', sensitive: true },
    { key: 'standby', label: 'Standby Vehicle Ops' },
    { key: 'pool-categories', label: 'Manage Pool Categories' },
    { key: 'export', label: 'Export' },
  ]},
  { module: 'customers', label: 'Customers', group: 'core', navHref: '/customers', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
  // Read-only federated timeline (src/server/vehicleHistory) — it owns no
  // rows of its own, so it has no editable fields and never will.
  { module: 'vehicle-history', label: 'Vehicle History', group: 'core', navHref: '/vehicle-history', fields: [], actions: [
    { key: 'export', label: 'Export' },
  ]},
  // Vehicle checks (src/app/api/vehicle-checks) — read-only admin search over
  // mobile condition captures (check-out / check-in / checklist). Rows are
  // written only by the mobile voucher flow, so no editable fields.
  // damage:* = close-rental damage billing (src/lib/damageBilling/permissions.ts).
  { module: 'vehicle-checks', label: 'Vehicle Checks', group: 'core', navHref: '/vehicle-checks', fields: [], actions: [
    { key: 'damage:assess', label: 'Assess close-rental damage' },
    // Raising a line above the engine price needs a manager.
    { key: 'damage:approve-raise', label: 'Approve raised damage charges', sensitive: true },
    { key: 'damage:send', label: 'Sign & send damage settlement' },
    { key: 'damage:outcome', label: 'Record damage settlement outcome' },
  ]},
  // Pre-open readiness & QC sign-off (src/app/api/pre-open/*) — prep actions
  // derived from the phone's pre-open check, then a QC Lead's Ready for
  // Delivery sign-off. Grants: src/lib/preopen/permissions.ts.
  { module: 'pre-open', label: 'Pre-Open QC', group: 'core', navHref: '/pre-open', fields: [], actions: [
    { key: 'preopen:manage-actions', label: 'Manage prep actions' },
    { key: 'preopen:waive-action', label: 'Waive a prep action' },
    { key: 'preopen:workshop', label: 'Send prep actions to workshop' },
    { key: 'preopen:qc-sign', label: 'QC sign-off (Ready for Delivery)', sensitive: true },
    { key: 'preopen:override', label: 'Override a missing pre-open at delivery', sensitive: true },
  ]},
  // Breakdown Roster (src/app/api/breakdown-roster/*) — Main / Standby 2 /
  // Standby 3 per day, the duty-allowance rate card and the monthly payout.
  // Cells are edited as whole-day rows, so writes are actions, not fields.
  { module: 'breakdown-roster', label: 'Breakdown Roster', group: 'operations', navHref: '/breakdown-roster', fields: [], actions: [
    // edit/generate are sensitive so view-only roles (recovery_team, manager)
    // cannot change the duty roster that gates No. 1 SRT actions.
    { key: 'edit', label: 'Edit Roster Days', sensitive: true },
    { key: 'generate', label: 'Generate Month Rotation', sensitive: true },
    { key: 'manage-rates', label: 'Manage Rate Card', sensitive: true },
    { key: 'adjust', label: 'Payout Adjustments', sensitive: true },
    { key: 'export', label: 'Export' },
  ]},
];
