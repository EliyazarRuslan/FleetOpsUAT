'use client';

import { useSyncExternalStore } from 'react';

export type SocketStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

/**
 * Module-level store for the single Socket.io connection owned by
 * useSocketEvents. The top-bar Live pill reads it; no second socket.
 */
let status: SocketStatus = 'connecting';
const listeners = new Set<() => void>();

export function getSocketStatus(): SocketStatus {
  return status;
}

export function setSocketStatus(next: SocketStatus): void {
  if (next === status) return;
  status = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSocketStatus(): SocketStatus {
  return useSyncExternalStore(subscribe, getSocketStatus, () => 'connecting');
}
