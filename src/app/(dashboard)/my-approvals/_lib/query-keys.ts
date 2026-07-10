/** React Query cache key for the pending-approvals queue. Shared by the page
 * query and the card mutations so both stay in sync on invalidation. */
export const MY_APPROVALS_KEY = ['my-approvals'] as const;
