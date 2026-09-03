/* Shared "what went wrong" derivation for settings sections backed by a
 * TanStack query. A thrown/network error wins; otherwise the API envelope's
 * own `error` field surfaces. Pure helpers — no React. */

interface SectionQueryState<TData> {
  isError: boolean;
  error: unknown;
  data: TData | undefined;
}

/** Envelopes that carry an optional `error` string alongside their payload. */
export function sectionErrorMessage(
  q: SectionQueryState<{ error?: string }>,
  fallback: string,
): string | null {
  if (q.isError) return q.error instanceof Error ? q.error.message : fallback;
  return q.data?.error ?? null;
}

/** Envelopes whose failure is signalled by a strict `success === false`. */
export function sectionErrorMessageOnFailure(
  q: SectionQueryState<{ success: boolean; error?: string }>,
  fallback: string,
): string | null {
  if (q.isError) return q.error instanceof Error ? q.error.message : fallback;
  if (q.data && q.data.success === false) return q.data.error ?? fallback;
  return null;
}
