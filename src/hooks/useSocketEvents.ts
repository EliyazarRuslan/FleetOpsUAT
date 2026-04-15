'use client';

import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, Socket } from 'socket.io-client';

let socket: Socket | null = null;

function getSocketUrl(): string {
  if (process.env.NEXT_PUBLIC_SOCKET_URL) {
    return process.env.NEXT_PUBLIC_SOCKET_URL;
  }
  const port = process.env.NEXT_PUBLIC_SOCKET_PORT || '3002';
  if (typeof window !== 'undefined') {
    return `${window.location.protocol}//${window.location.hostname}:${port}`;
  }
  return '';
}

function getSocket(): Socket {
  if (!socket) {
    socket = io(getSocketUrl(), {
      transports: ['websocket', 'polling'],
      autoConnect: true,
    });
  }
  return socket;
}

/**
 * Connect to Socket.io and invalidate React Query caches on events.
 * Use in the dashboard layout so all pages benefit.
 */
export function useSocketEvents() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const s = getSocket();

    s.on('breakdown:new', () => {
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
    });

    s.on('breakdown:updated', () => {
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
    });

    s.on('status:changed', () => {
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['availability'] });
    });

    s.on('job:created', () => {
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['slots'] });
    });

    s.on('job:updated', () => {
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['slots'] });
    });

    s.on('workshop:updated', () => {
      queryClient.invalidateQueries({ queryKey: ['workshop'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
    });

    s.on('fleet:updated', () => {
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
    });

    return () => {
      s.off('breakdown:new');
      s.off('breakdown:updated');
      s.off('status:changed');
      s.off('job:created');
      s.off('job:updated');
      s.off('workshop:updated');
      s.off('fleet:updated');
    };
  }, [queryClient]);
}
