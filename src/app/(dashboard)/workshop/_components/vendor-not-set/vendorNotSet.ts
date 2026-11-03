// Data layer for the Workshop "Vendor not set" queue (plan Task 4.7).
import { vendorUsersRequest } from '../vendor-users/vendorUsers.helpers';

export interface VendorNotSetJob {
  workshopJobId: string;
  vehicleNumber: string | null;
  workshopName: string | null;
  checkedInAt: string | null;
}

export interface WorkshopVendorOption {
  id: string;
  name: string;
}

export const VENDOR_NOT_SET_KEY = ['workshop', 'vendor-not-set'] as const;
export const WORKSHOP_VENDORS_KEY = ['vendors', 'WORKSHOP', 'active'] as const;
export const QUEUE_PARAM = 'queue';
export const QUEUE_VALUE = 'vendor-not-set';

export const fetchVendorNotSet = () => vendorUsersRequest<VendorNotSetJob[]>('/api/workshop/vendor-not-set');
export const fetchWorkshopVendors = () => vendorUsersRequest<WorkshopVendorOption[]>('/api/vendors?type=WORKSHOP');

export function assignVendorRequest(workshopJobId: string, vendorId: string): Promise<unknown> {
  return vendorUsersRequest(`/api/workshop/${encodeURIComponent(workshopJobId)}/vendor`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vendorId }),
  });
}

/** The list without one job (new array; the cache is never mutated). */
export const withoutJob = (jobs: readonly VendorNotSetJob[] | undefined, workshopJobId: string): VendorNotSetJob[] =>
  (jobs ?? []).filter((j) => j.workshopJobId !== workshopJobId);
