/**
 * Socket.io server entrypoint.
 * Run alongside Next.js: npx tsx server.ts
 */
import { initSocketServer } from './src/server/socket';

initSocketServer();
console.log('[server] Socket.io server started');
