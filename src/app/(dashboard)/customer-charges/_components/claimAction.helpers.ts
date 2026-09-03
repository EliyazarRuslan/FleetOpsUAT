import type { CustomerClaimDto } from './claimTypes';

/** True when a non-empty override is not a non-negative number. */
export function isOverrideInvalid(raw: string): boolean {
  const value = raw.trim();
  return value !== '' && (Number.isNaN(Number(value)) || Number(value) < 0);
}

/** BILLED / REJECTED render the read-only summary panel. */
export function isTerminalStatus(status: CustomerClaimDto['status']): boolean {
  return status === 'BILLED' || status === 'REJECTED';
}
