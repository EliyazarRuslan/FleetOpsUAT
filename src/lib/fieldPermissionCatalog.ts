// Single source of truth for the role::module::field permission scheme.
// Consumed by the Field Permissions settings UI, /api/me/permissions and the
// seed scripts so the admin matrix always covers every field the write
// handlers actually accept (fc_field_permissions is deny-by-default — a field
// missing from this catalog can only ever be edited by super_admin).

/** Sentinel field name: module-level READ access (default allow — an explicit
 *  can_edit=0 row hides the module's data from the role). */
export const MODULE_READ_FIELD = '__module__';

/** Sentinel field name: module-level CREATE access (default allow — an
 *  explicit can_edit=0 row blocks the role from creating records). */
export const MODULE_CREATE_FIELD = '__create__';

export interface FieldPermissionField {
  key: string;
  label: string;
}

export interface FieldPermissionModule {
  module: string;
  label: string;
  fields: FieldPermissionField[];
}

export const FIELD_MODULES: FieldPermissionModule[] = [
  { module: 'fleet-listing', label: 'Fleet Listing', fields: [
    { key: 'cceOwner', label: 'CCE' }, { key: 'backupCce', label: 'Backup CCE' }, { key: 'workshop', label: 'Workshop' },
    { key: 'vepInstall', label: 'VEP Install' }, { key: 'dpsFmp', label: 'FMP' }, { key: 'remarks1', label: 'Internal Remarks' },
    { key: 'userRemarks', label: 'User Remarks' }, { key: 'warrantyRemarks', label: 'Warranty' },
    { key: 'transportCharges', label: 'Transport Charges' }, { key: 'picContract', label: 'PIC Contract' },
    { key: 'ltaArranged', label: 'LTA Arranged' }, { key: 'servicingAppBooked', label: 'SVC Booked' },
  ]},
  // Generic fleet tabs — module strings match each src/app/api/fleet/<tab>
  // route's filterEditableFields call; keys mirror its EDITABLE_FIELDS.
  { module: 'lta', label: 'LTA Inspections', fields: [
    { key: 'status', label: 'Status' }, { key: 'daysLeft', label: 'Days Left' },
    { key: 'svcDaysLeft', label: 'SVC Days Left' }, { key: 'roadTaxExpiry', label: 'Road Tax Expiry' },
    { key: 'inspectionOpenDate', label: 'Inspection Open Date' }, { key: 'remarks', label: 'Remarks' },
  ]},
  { module: 'vep', label: 'VEP', fields: [
    { key: 'jpjStatus', label: 'JPJ Status' }, { key: 'needInstall', label: 'Need Install' },
    { key: 'arrangeDate', label: 'Arrange Date' }, { key: 'remarks', label: 'Remarks' },
    { key: 'vepStatus', label: 'VEP Status' }, { key: 'tagStatus', label: 'Tag Status' },
    { key: 'vehicleType', label: 'Vehicle Type' }, { key: 'paymentDate', label: 'Payment Date' },
    { key: 'expiryDate', label: 'Expiry Date' },
  ]},
  { module: 'obu', label: 'OBU', fields: [
    { key: 'obuLabel', label: 'OBU Label' }, { key: 'installDate', label: 'Install Date' },
    { key: 'installedBy', label: 'Installed By' }, { key: 'location', label: 'Location' },
    { key: 'sortStatus', label: 'Sort Status' }, { key: 'arrangeDate', label: 'Arrange Date' },
    { key: 'cashCardReceived', label: 'Cash Card Received' },
  ]},
  { module: 'car-track', label: 'Car Track', fields: [
    { key: 'company', label: 'Company' }, { key: 'contractEnd', label: 'Contract End' },
    { key: 'contractState', label: 'Contract State' }, { key: 'clientName', label: 'Client Name' },
    { key: 'anniversaryDate', label: 'Anniversary Date' }, { key: 'remarks', label: 'Remarks' },
  ]},
  { module: 'avp', label: 'AVP', fields: [
    { key: 'customer', label: 'Customer' }, { key: 'avpDue', label: 'AVP Due' },
    { key: 'daysTodue', label: 'Days To Due' }, { key: 'vetaInstall', label: 'VETA Install' },
    { key: 'cce', label: 'CCE' }, { key: 'action', label: 'Action' }, { key: 'remarks', label: 'Remarks' },
  ]},
  { module: 'recalls', label: 'Vehicle Recalls', fields: [
    { key: 'model', label: 'Model' }, { key: 'recallDate', label: 'Recall Date' },
    { key: 'details', label: 'Details' }, { key: 'cce', label: 'CCE' },
    { key: 'appointmentBooked', label: 'Appointment Booked' }, { key: 'remarks', label: 'Remarks' },
  ]},
  { module: 'cce-assignment', label: 'CCE Assignment', fields: [
    { key: 'cceCustomer', label: 'CCE Customer' }, { key: 'backupCce', label: 'Backup CCE' },
    { key: 'towingVendor', label: 'Towing Vendor' }, { key: 'towPhone', label: 'Tow Phone' },
    { key: 'transportCode', label: 'Transport Code' }, { key: 'conditions', label: 'Conditions' },
    { key: 'customerName', label: 'Customer Name' },
  ]},
  { module: 'fmp', label: 'FMP Servicing', fields: [
    { key: 'workshopFmp', label: 'Workshop FMP' }, { key: 'intervalMonths', label: 'Interval (Months)' },
    { key: 'intervalKm', label: 'Interval (KM)' }, { key: 'nextServiceDate', label: 'Next Service Date' },
    { key: 'cce', label: 'CCE' }, { key: 'cannotMiss', label: 'Cannot Miss' }, { key: 'remarks', label: 'Remarks' },
  ]},
  // Union of the fleet Accidents tab (/api/fleet/accidents) and the Accident
  // module (/api/accidents) — both enforce module 'accidents'.
  { module: 'accidents', label: 'Accidents', fields: [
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
  ]},
  // Union of the two registers behind the combined module: the availability
  // register (api/vehicle-availability EDITABLE_FIELDS) and the replacement
  // pool (api/fleet/replacements EDITABLE_FIELDS). Keep in sync with both.
  { module: 'vehicle-availability', label: 'Vehicle Availability & Replacement', fields: [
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
  ]},
  // Mirrors EDITABLE_FIELDS in src/app/api/detailing/route.ts — keep in sync,
  // otherwise the missing field is super_admin-only forever.
  { module: 'detailing', label: 'Command Center', fields: [
    { key: 'jobPic', label: 'Job PIC' }, { key: 'status', label: 'Status' }, { key: 'jobScope', label: 'Job Scope' },
    { key: 'remarks', label: 'Remarks' }, { key: 'jobDate', label: 'Reschedule Date' }, { key: 'timeSlot', label: 'Time Slot' },
    { key: 'workshopScopes', label: 'Workshop & Scope' }, { key: 'jobType', label: 'Job Type' },
    { key: 'username', label: 'Customer Name' }, { key: 'contactNumber', label: 'Contact Number' },
    { key: 'vehicleNumber', label: 'Vehicle Number' }, { key: 'vehicleModel', label: 'Vehicle Model' },
    { key: 'replacementVehicle', label: 'Replacement Vehicle' }, { key: 'replacementVehicleModel', label: 'Replacement Model' },
    { key: 'backToBack', label: 'Back To Back' }, { key: 'company', label: 'Company' },
    { key: 'address', label: 'Address' }, { key: 'jobTime', label: 'Job Time' },
    { key: 'sendToWorkshop', label: 'Send To Workshop' }, { key: 'pickUpBy', label: 'Pick Up By' },
    { key: 'retBy', label: 'Return By' }, { key: 'rplVehLocation', label: 'RPL Veh Location' },
    { key: 'userEmail', label: 'User Email' }, { key: 'detailId', label: 'Detail ID' },
    { key: 'jobTiming', label: 'Job Timing' }, { key: 'taskStatus', label: 'Task Status' },
    { key: 'pitstopOrderId', label: 'Pitstop Order ID' },
  ]},
];
