/* ----------------------------------------------------------------------------
 * Shared primitives for the data-load Excel upload wizards
 * (FixedUploadSection + FleetUploadSection). Keep this free of JSX so it can be
 * imported from both the section components and their step panels.
 * -------------------------------------------------------------------------- */

export const ACCEPT = '.xlsx,.xls';

/** Standard API envelope returned by the upload preview/commit endpoints. */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
