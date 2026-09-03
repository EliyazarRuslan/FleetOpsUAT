export type ListPhase = 'loading' | 'error' | 'ready';

/** Collapse react-query's loading/error flags into one phase (loading wins, as before). */
export function listPhase(isLoading: boolean, isError: boolean): ListPhase {
  if (isLoading) return 'loading';
  return isError ? 'error' : 'ready';
}
