/** React Query cache key for the pending-approvals queue. Shared by the page
 * query and the card mutations so both stay in sync on invalidation. */
export const MY_APPROVALS_KEY = ['my-approvals'] as const;

/** Decisions the user already made (the "Decided" tab). Under MY_APPROVALS_KEY,
 * so approving / rejecting refreshes it too. */
export const MY_DECIDED_KEY = ['my-approvals', 'decided'] as const;
