/**
 * Cross-process notification bridge for the workflow engine (NOTIF-01/02).
 *
 * The Next.js process and the socket.io process (server.ts) are separate Node
 * processes -- src/server/socket.ts's `io` singleton is `null` outside its own
 * process, so calling emitEvent() from here would silently no-op (see
 * 02-RESEARCH.md "Common Pitfalls" Pitfall 1). notifyWorkflow() is therefore a
 * PARALLEL, INDEPENDENT mechanism to src/server/events.ts, not an extension of
 * it: it posts to the socket process over an internal HTTP bridge
 * (POST /internal/emit) instead of sharing an in-process object reference.
 * Per D-01, this phase uses that HTTP bridge, not a Redis pub/sub
 * adapter/emitter -- no new npm packages are added.
 *
 * Contract (mirrors src/lib/rate-limit.ts's graceful-degradation pattern):
 * notifyWorkflow NEVER throws to its caller and NEVER blocks it -- the
 * workflow mutation that triggered the notification has already committed by
 * the time this is called. The fetch is fire-and-forget (not awaited);
 * failures are logged at most once per minute so a hung/unreachable socket
 * process can never flood stdout or wedge the caller. An
 * AbortSignal.timeout(2000) bounds the request so a hung socket process can
 * never hang the caller either. If SOCKET_BRIDGE_SECRET is unset, this
 * degrades to a logged no-op instead of posting an unauthenticated event --
 * the client's 30s poll remains the fallback (NOTIF-03).
 *
 * Do NOT import from './socket' or './events' / '@/server/events'.
 */

// Throttled logging -- mirrors src/lib/rate-limit.ts: a full piped stdout
// makes console.* block synchronously, so never log on a hot path more than
// once per minute.
let lastWarnAt = 0;
function warnThrottled(message: string): void {
  const now = Date.now();
  if (now - lastWarnAt < 60_000) return;
  lastWarnAt = now;
  console.warn(message);
}

/**
 * Fire-and-forget: post a workflow event to the socket process's internal
 * bridge. Never throws; the returned value is `void` -- callers must not
 * (and cannot) await a result.
 */
export function notifyWorkflow(channel: string, payload: unknown): void {
  const secret = process.env.SOCKET_BRIDGE_SECRET;
  if (!secret) {
    warnThrottled(
      '[notify] SOCKET_BRIDGE_SECRET not set -- skipping workflow event (30s poll remains the fallback)',
    );
    return;
  }

  const port = process.env.SOCKET_PORT || '3002';
  const url = `http://127.0.0.1:${port}/internal/emit`;

  // Not awaited -- the caller's transaction already committed and must not be
  // blocked or failed by a slow/unreachable socket process.
  fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-bridge-secret': secret,
    },
    body: JSON.stringify({ channel, payload }),
    signal: AbortSignal.timeout(2000),
  }).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    warnThrottled(`[notify] Failed to reach socket bridge (falling back to poll): ${message}`);
  });
}
