'use client';

/**
 * One-shot holder for the completion receipt a form leaves behind.
 *
 * In memory only: the forms navigate with client-side `router.replace`, so
 * the module survives into the destination screen; a full reload simply
 * drops the receipt (the queue and Sync still hold the truth). Nothing here
 * touches the offline queue or a submit — showing a receipt can never
 * change what is sent.
 */
import { useSyncExternalStore } from 'react';
import type { CompletionReceipt } from './receipt';

let current: CompletionReceipt | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): CompletionReceipt | null {
  return current;
}

function getServerSnapshot(): CompletionReceipt | null {
  return null;
}

/** Stash the receipt right before (or instead of) navigating. Never throws. */
export function showReceipt(receipt: CompletionReceipt): void {
  current = receipt;
  emit();
}

/** Drop the receipt (dismissed, or the runner moved on). */
export function dismissReceipt(): void {
  if (current === null) return;
  current = null;
  emit();
}

/** The pending receipt, or null. */
export function useCompletionReceipt(): CompletionReceipt | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
