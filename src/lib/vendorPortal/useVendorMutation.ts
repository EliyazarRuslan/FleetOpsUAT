'use client';

// TanStack useMutation wrapper that gives every user intent ONE Idempotency-Key
// (spec §15 "Double submit / retries"). The key is minted when the intent is
// first triggered and reused for any retry of the same variables — TanStack's
// own retries and a user pressing "Try again" after a failure. A success, a
// reset, or different variables start a new intent with a fresh key.
//
// Offline-safe (plan Task 3.7): a network failure (status 0) sets `offline`;
// `retryLast()` replays the last call — same variables, same per-call
// callbacks, therefore the same key — and the browser's `online` event
// triggers one automatic retryLast() per failure.
import { useCallback, useEffect, useRef } from 'react';
import {
  useMutation, type MutateOptions, type UseMutationOptions, type UseMutationResult,
} from '@tanstack/react-query';
import { newIdempotencyKey, type VendorApiError } from './client';

export interface VendorMutationContext {
  idempotencyKey: string;
}

export type VendorMutationOptions<TData, TVars> = Omit<
  UseMutationOptions<TData, VendorApiError, TVars>,
  'mutationFn'
> & {
  mutationFn: (variables: TVars, ctx: VendorMutationContext) => Promise<TData>;
};

interface Intent {
  fingerprint: string | null;
  key: string;
}

/** Stable identity for variables; null (never equal) when they cannot be serialised. */
function fingerprintOf(variables: unknown): string | null {
  try {
    return JSON.stringify(variables ?? null);
  } catch {
    return null;
  }
}

export type VendorMutationResult<TData, TVars> = UseMutationResult<TData, VendorApiError, TVars> & {
  /** The last attempt failed for lack of a connection (nothing reached the server). */
  offline: boolean;
  /** Replay the last call with the same variables, callbacks and Idempotency-Key. */
  retryLast: () => void;
};

type CallOptions<TData, TVars> = MutateOptions<TData, VendorApiError, TVars>;

export function useVendorMutation<TData = unknown, TVars = void>(
  options: VendorMutationOptions<TData, TVars>,
): VendorMutationResult<TData, TVars> {
  const intentRef = useRef<Intent | null>(null);
  const lastCallRef = useRef<{ variables: TVars; options?: CallOptions<TData, TVars> } | null>(null);
  const { mutationFn, onSuccess, ...rest } = options;

  const mutation = useMutation<TData, VendorApiError, TVars>({
    ...rest,
    mutationFn: (variables) => {
      const fingerprint = fingerprintOf(variables);
      let intent = intentRef.current;
      if (!intent || intent.fingerprint === null || intent.fingerprint !== fingerprint) {
        intent = { fingerprint, key: newIdempotencyKey() };
        intentRef.current = intent;
      }
      return mutationFn(variables, { idempotencyKey: intent.key });
    },
    onSuccess: (...args) => {
      intentRef.current = null;
      return onSuccess?.(...args);
    },
  });

  const { reset: baseReset, mutate: baseMutate } = mutation;
  const reset = useCallback(() => {
    intentRef.current = null;
    lastCallRef.current = null;
    baseReset();
  }, [baseReset]);

  const mutate = useCallback(
    (variables: TVars, callOptions?: CallOptions<TData, TVars>) => {
      lastCallRef.current = { variables, options: callOptions };
      baseMutate(variables, callOptions);
    },
    [baseMutate],
  );

  const retryLast = useCallback(() => {
    const last = lastCallRef.current;
    if (last) baseMutate(last.variables, last.options);
  }, [baseMutate]);

  const offline = mutation.isError && mutation.error.status === 0;
  // Re-armed per attempt (submittedAt), so a retry that fails offline again
  // gets its own single automatic retry on the next `online` event.
  const attempt = mutation.submittedAt;
  useEffect(() => {
    if (!offline) return;
    window.addEventListener('online', retryLast, { once: true });
    return () => window.removeEventListener('online', retryLast);
  }, [offline, retryLast, attempt]);

  return { ...mutation, mutate, reset, offline, retryLast };
}
