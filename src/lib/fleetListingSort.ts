/**
 * GET /api/fleet sort whitelist: client sort key → fc_fleet_listing column.
 * Shared so the listing's saved-view column config cannot drift from what
 * the API accepts. Column names are constants, never user input.
 */
export const FLEET_LISTING_SORTABLE: Readonly<Record<string, string>> = {
  vehicleNumber: 'vehicle_no',
  customerName: 'customer_name',
  model: 'model',
  cceOwner: 'cce_customer',
  backupCce: 'backup_cce',
  salesman: 'salesman',
  servicingOverdue: 'servicing_overdue',
};
