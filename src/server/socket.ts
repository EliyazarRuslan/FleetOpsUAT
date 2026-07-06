import { Server as SocketServer } from 'socket.io';
import http from 'http';

/**
 * Socket.io server — runs on SOCKET_PORT (default 3002).
 *
 * Event channels:
 *   breakdown:new       — new breakdown reported
 *   breakdown:updated   — breakdown status changed
 *   status:changed      — vehicle status changed
 *   job:created         — new job created
 *   job:updated         — job status changed
 *   workshop:updated    — workshop job status changed
 *   fleet:updated       — vehicle override changed
 */

let io: SocketServer | null = null;

function configuredOrigins(): string[] {
  const defaults = [
    'http://localhost:4015',
    'http://10.10.0.213:4015',
    'http://localhost:4010',
    'http://localhost:3000',
    'http://127.0.0.1:4015',
    'http://127.0.0.1:4010',
    'https://fleetopsuat.goldbell.com.sg:4010',
    'https://10.88.0.69:4010',
  ];
  const envOrigins = [
    process.env.PUBLIC_APP_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NEXT_PUBLIC_SOCKET_URL,
  ].filter(Boolean) as string[];

  return Array.from(new Set([...defaults, ...envOrigins].map((origin) => origin.replace(/\/$/, ''))));
}

export function initSocketServer(): SocketServer {
  if (io) return io;

  const port = parseInt(process.env.SOCKET_PORT || '3002');
  const server = http.createServer();

  io = new SocketServer(server, {
    cors: {
      origin: configuredOrigins(),
      credentials: true,
    },
  });

  io.on('connection', (socket) => {
    console.log(`[socket] Client connected: ${socket.id}`);
    socket.on('disconnect', () => {
      console.log(`[socket] Client disconnected: ${socket.id}`);
    });
  });

  server.listen(port, () => {
    console.log(`[socket] Socket.io server running on port ${port}`);
  });

  return io;
}

/** Emit an event to all connected clients */
export function emitEvent(channel: string, data: unknown): void {
  if (io) {
    io.emit(channel, data);
  }
}
