// Permissions for the vendor-quote review surfaces (markup, approver context,
// PDFs, customer send). Explicit legacy allowlists: in legacy (pre-v2) mode an
// omitted list would let every logged-in staff role through.
import type { Role } from '@/types/auth';
import { WORKSHOP_WRITE_ROLES } from '../access';

/** Legacy (pre-v2) view audience: the Workshop data API's own allowlist, plus
 *  the manager who decides quotes over the threshold (GB_QUOTA_MGR). */
export const QUOTATION_VIEW_LEGACY_ROLES: Role[] = [...WORKSHOP_WRITE_ROLES, 'manager'];

export const SET_MARKUP_ACTION = 'quotation:set-markup';
export const SEND_CUSTOMER_ACTION = 'quotation:send-customer';
/** Legacy (pre-v2) allowlist for pricing actions: without it every logged-in
 *  staff role would pass in legacy mode. */
export const PRICING_LEGACY_ROLES: Role[] = ['super_admin', 'cce', 'manager'];
