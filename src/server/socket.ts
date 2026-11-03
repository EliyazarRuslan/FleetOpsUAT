import { Server as SocketServer } from 'socket.io';
import http from 'http';
import crypto from 'crypto';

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
 *   workshop:ready-return — vendor marked a workshop job ready to collect
 *   fleet:updated       — vehicle override changed
 *   timesheet:updated   — an employee's monthly time record changed
 *                         ({ email: string | null, month: 'yyyy-mm' }; email
 *                         null = roster write touching every rostered sheet)
 *
 * Internal bridge:
 *   POST /internal/emit — cross-process bridge used by src/server/workflow/notify.ts
 *   (the Next.js process) to broadcast workflow events (NOTIF-01/02) through this
 *   process's `io` singleton. Gated by a shared secret (SOCKET_BRIDGE_SECRET),
 *   compared in constant time. Fails closed: unset secret or mismatch never
 *   broadcasts. Runs on the SAME http server as Socket.io (shared SOCKET_PORT).
 */

let io: SocketServer | null = null;

// Logged once at startup/first-request so a misconfigured deploy is visible
// without spamming stdout on every bridge attempt.
let bridgeDisabledWarned = false;

const INTERNAL_EMIT_PATH = '/internal/emit';
const MAX_BRIDGE_BODY_BYTES = 64 * 1024; // generous cap for a small {channel, payload} JSON body

/** Constant-time secret comparison; guards length first so it never throws. */
function secretsMatch(provided: string, expected: string): boolean {
  const providedBuf = Buffer.from(provided);
  const expectedBuf = Buffer.from(expected);
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Handles POST /internal/emit; every other path (including Socket.io's own
 * `/socket.io/*` transport requests) is intentionally left untouched so
 * Socket.io's own request listener (attached after this one) can still
 * handle it — this function must never call res.end() for a path outside
 * its own scope.
 */
function bridgeRequestHandler(req: http.IncomingMessage, res: http.ServerResponse): void {
  const url = req.url ?? '';
  if (!url.startsWith(INTERNAL_EMIT_PATH)) {
    return; // not ours — let Socket.io's listener handle it (or nothing does)
  }

  if (req.method !== 'POST' || url !== INTERNAL_EMIT_PATH) {
    res.writeHead(404).end();
    return;
  }

  const secret = process.env.SOCKET_BRIDGE_SECRET;
  if (!secret) {
    if (!bridgeDisabledWarned) {
      bridgeDisabledWarned = true;
      console.warn(
        '[socket] SOCKET_BRIDGE_SECRET is not set — /internal/emit bridge disabled (fail closed, no broadcasts)',
      );
    }
    res.writeHead(503).end();
    return;
  }

  const providedHeader = req.headers['x-bridge-secret'];
  const provided = Array.isArray(providedHeader) ? providedHeader[0] : providedHeader;
  if (!provided || !secretsMatch(provided, secret)) {
    res.writeHead(403).end();
    return;
  }

  let body = '';
  let tooLarge = false;
  req.on('data', (chunk: Buffer) => {
    if (tooLarge) return;
    body += chunk;
    if (body.length > MAX_BRIDGE_BODY_BYTES) {
      tooLarge = true;
      res.writeHead(413).end();
      req.destroy();
    }
  });
  req.on('end', () => {
    if (tooLarge) return;
    let parsed: { channel?: unknown; payload?: unknown };
    try {
      parsed = JSON.parse(body) as { channel?: unknown; payload?: unknown };
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (typeof parsed.channel !== 'string' || parsed.channel.length === 0) {
      res.writeHead(400).end();
      return;
    }
    if (io) {
      io.emit(parsed.channel, parsed.payload);
    }
    res.writeHead(204).end();
  });
}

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
  const server = http.createServer(bridgeRequestHandler);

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
export function emitEvent(channel: string, data: unknown): boolean {
  if (io) {
    io.emit(channel, data);
    return true;
  }
  return false;
}
