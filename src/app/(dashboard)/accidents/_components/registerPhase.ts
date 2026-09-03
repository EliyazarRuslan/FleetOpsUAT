export type RegisterPhase = 'error' | 'loading' | 'ready';

/** Collapse the query flags into one phase — error wins over loading, as before. */
export function registerPhase(isError: boolean, loading: boolean): RegisterPhase {
  if (isError) return 'error';
  return loading ? 'loading' : 'ready';
}
