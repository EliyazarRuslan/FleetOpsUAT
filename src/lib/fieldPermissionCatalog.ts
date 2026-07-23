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
  { module: 'accidents', label: 'Accidents', fields: [
    { key: 'cce', label: 'CCE' }, { key: 'claimType', label: 'Claim Type' }, { key: 'workshop', label: 'Workshop' },
    { key: 'description', label: 'Description' }, { key: 'remarks', label: 'Remarks' }, { key: 'mxStatus', label: 'MX Status' },
    { key: 'section', label: 'Section Transfer' }, { key: 'excessAmount', label: 'Excess Amount' },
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
