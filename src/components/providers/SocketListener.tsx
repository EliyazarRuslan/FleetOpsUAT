'use client';

import { useSocketEvents } from '@/hooks/useSocketEvents';

/** Invisible component that connects to Socket.io and listens for real-time events */
export default function SocketListener() {
  useSocketEvents();
  return null;
}
