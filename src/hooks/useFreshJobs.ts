'use client';

/**
 * Tracks recently-arrived job IDs so the UI can render a short-lived glow on
 * the new row. Module-level Map keeps state outside React so socket listeners
 * can push without owning a component tree; subscribers re-render on change.
 */

import { useEffect, useState } from 'react';

export type FreshTone = 'slot' | 'waitlist' | 'breakdown';
type Namespace = 'detailing' | 'breakdown';

interface FreshRecord {
  tone: FreshTone;
  expiresAt: number;
}

const fresh = new Map<string, FreshRecord>();
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

function key(ns: Namespace, id: string) {
  return `${ns}:${id}`;
}

/** Mark a job as newly arrived. Glow auto-expires after `ttlMs`. */
export function markFresh(ns: Namespace, id: string, tone: FreshTone, ttlMs = 6000) {
  const k = key(ns, id);
  fresh.set(k, { tone, expiresAt: Date.now() + ttlMs });
  notify();
  setTimeout(() => {
    const rec = fresh.get(k);
    if (rec && rec.expiresAt <= Date.now()) {
      fresh.delete(k);
      notify();
    }
  }, ttlMs + 100);
}

/**
 * Subscribe once at parent render; returns a stable lookup that safe-reads the
 * Map without violating rules-of-hooks inside .map loops.
 */
export function useFreshRegistry() {
  const [, force] = useState(0);
  useEffect(() => {
    const fn = () => force((x) => x + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return (ns: Namespace, id: string | null | undefined): FreshTone | null => {
    if (!id) return null;
    const rec = fresh.get(key(ns, id));
    if (!rec) return null;
    if (rec.expiresAt < Date.now()) return null;
    return rec.tone;
  };
}

/** Returns current glow tone for the job, or null if not fresh. */
export function useFreshTone(ns: Namespace, id: string | null | undefined): FreshTone | null {
  const [, force] = useState(0);
  useEffect(() => {
    const fn = () => force((x) => x + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  if (!id) return null;
  const rec = fresh.get(key(ns, id));
  if (!rec) return null;
  if (rec.expiresAt < Date.now()) return null;
  return rec.tone;
}

export function glowClass(tone: FreshTone | null): string {
  if (tone === 'slot') return 'glow-slot';
  if (tone === 'waitlist') return 'glow-waitlist';
  if (tone === 'breakdown') return 'glow-breakdown';
  return '';
}
