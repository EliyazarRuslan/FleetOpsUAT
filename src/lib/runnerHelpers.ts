/**
 * Shared utilities for runner-token flow.
 * Phone normalization targets wa.me which accepts digits-only international format without '+'.
 */
export function normalizePhone(raw: string | null | undefined): string {
  if (!raw) return '';
  let digits = raw.replace(/\D/g, '');
  // Assume +65 Singapore if 8 digits and starts with 6/8/9
  if (digits.length === 8 && /^[689]/.test(digits)) digits = '65' + digits;
  return digits;
}

export function generatePin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export type RunnerStatus = 'TO_START' | 'EN_ROUTE' | 'IN_PROGRESS' | 'PICKED_UP' | 'DELIVERED' | 'ISSUE';

export const RUNNER_STATUS_LABEL: Record<RunnerStatus, string> = {
  TO_START: 'To Start',
  EN_ROUTE: 'En Route',
  IN_PROGRESS: 'In Progress',
  PICKED_UP: 'Picked Up',
  DELIVERED: 'Delivered',
  ISSUE: 'Issue',
};
