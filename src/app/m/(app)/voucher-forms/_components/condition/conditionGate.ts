'use client';

// The seam between each section's condition block and the voucher page:
// blocks publish whether their section may be signed (readings confirmed, no
// Major mark without a photo) and register a "before signing" step (fresh GPS
// + flush the save); the page reads the gates and runs the step before a
// signature in that section. A tiny external store — no prop drilling across
// the editor, and no effect-driven parent state.
import { useSyncExternalStore } from 'react';

export interface ConditionGate {
  ready: boolean;
  /** Why signing waits, in plain words; null when ready. */
  reason: string | null;
  /** The mark to jump to ("Show"), when the reason is a mark. */
  markId: string | null;
  /** Element id "Show" jumps to when the reason is not a mark (e.g. a voucher field's section). */
  targetId?: string;
  /** Condition items counted into the section's progress ring. */
  progress: { filled: number; total: number };
}

/** A condition section whose block has not reported yet (still loading). */
export const PENDING_GATE: ConditionGate = {
  ready: false,
  reason: 'Vehicle condition is still loading.',
  markId: null,
  progress: { filled: 0, total: 2 },
};

type Listener = () => void;

let gates: ReadonlyMap<string, ConditionGate> = new Map();
const listeners = new Set<Listener>();
const beforeSign = new Map<string, () => Promise<void>>();

export const gateKey = (voucherId: string | number, sectionKey: string): string => `${voucherId}:${sectionKey}`;

function emit() {
  for (const l of listeners) l();
}

function sameGate(a: ConditionGate | undefined, b: ConditionGate): boolean {
  return Boolean(a) && a!.ready === b.ready && a!.reason === b.reason && a!.markId === b.markId
    && a!.progress.filled === b.progress.filled && a!.progress.total === b.progress.total;
}

export function setConditionGate(key: string, gate: ConditionGate): void {
  if (sameGate(gates.get(key), gate)) return;
  gates = new Map(gates).set(key, gate);
  emit();
}

export function clearConditionGate(key: string): void {
  if (!gates.has(key)) return;
  const next = new Map(gates);
  next.delete(key);
  gates = next;
  emit();
}

const subscribe = (l: Listener) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => gates;
const EMPTY: ReadonlyMap<string, ConditionGate> = new Map();

export function useConditionGates(): ReadonlyMap<string, ConditionGate> {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}

export function registerBeforeSign(key: string, step: () => Promise<void>): () => void {
  beforeSign.set(key, step);
  return () => {
    if (beforeSign.get(key) === step) beforeSign.delete(key);
  };
}

/** The pre-signature step could not save the stage's condition — the signature must wait; `message` is shown to the CCR. */
export class SignBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SignBlockedError';
  }
}

/**
 * Runs the section's pre-signature step. Throws only {@link SignBlockedError}
 * (the condition was not saved); anything else is logged and signing goes on —
 * it must never be blocked by GPS.
 */
export async function runBeforeSign(key: string): Promise<void> {
  const step = beforeSign.get(key);
  if (!step) return;
  try {
    await step();
  } catch (err) {
    if (err instanceof SignBlockedError) throw err;
    console.error('[vehicle-condition] pre-signature step failed', err);
  }
}

/** Test-only reset. */
export function resetConditionGates(): void {
  gates = new Map();
  beforeSign.clear();
  emit();
}
