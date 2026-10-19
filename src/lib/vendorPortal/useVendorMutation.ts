'use client';

// TanStack useMutation wrapper that gives every user intent ONE Idempotency-Key
// (spec §15 "Double submit / retries"). The key is minted when the intent is
// first triggered and reused for any retry of the same variables — TanStack's
// own retries and a user pressing "Try again" after a failure. A success, a
// reset, or different variables start a new intent with a fresh key.
import { useCallback, useRef } from 'react';
import { useMutation, type UseMutationOptions, type UseMutationResult } from '@tanstack/react-query';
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

export function useVendorMutation<TData = unknown, TVars = void>(
  options: VendorMutationOptions<TData, TVars>,
): UseMutationResult<TData, VendorApiError, TVars> {
  const intentRef = useRef<Intent | null>(null);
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

  const { reset: baseReset } = mutation;
  const reset = useCallback(() => {
    intentRef.current = null;
    baseReset();
  }, [baseReset]);

  return { ...mutation, reset };
}
