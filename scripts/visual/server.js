// Private fixture server, only run by the visual CLI. Never import server.ts
// here: the production socket process also runs database-backed workers.
const http = require('node:http');
const fs = require('node:fs');
const { Server } = require('socket.io');
const next = require('next');

const host = '127.0.0.1';
const web = http.createServer();
const socket = http.createServer();
const io = new Server(socket);
let app;
let stopping = false;

async function stop() {
  if (stopping) return;
  stopping = true;
  const timer = setTimeout(() => process.exit(1), 10000);
  timer.unref();
  web.close();
  web.closeAllConnections();
  await io.close();
  await app?.close();
  fs.rmSync(process.env.STATE_FILE, { force: true });
  process.exit(0);
}

function bind(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server.address().port));
  });
}

async function start() {
  const port = await bind(web, Number(process.env.WEB_PORT));
  const socketPort = await bind(socket, Number(process.env.SOCKET_PORT));
  process.env.NEXT_PUBLIC_SOCKET_URL = 'http://' + host + ':' + socketPort;
  // Webpack works with the shared node_modules symlink outside the Turbopack root.
  app = next({ dev: true, webpack: true, hostname: host, port });
  await app.prepare();
  const handle = app.getRequestHandler();
  web.on('request', (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/__visual') {
      if (req.method === 'POST' && req.headers.authorization === process.env.STOP_KEY) {
        res.end('stopping', stop);
      } else res.end(process.env.INSTANCE);
      return;
    }
    // Second line of defence if browser interception ever misses a request.
    if (/^\/(api|uploads|_next\/image)(\/|$)/i.test(path) || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(403).end('Fixture required');
      return;
    }
    return handle(req, res);
  });
  process.send({ base: 'http://' + host + ':' + port, socketPort });
  process.disconnect();
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
start().catch(error => { console.error(error); process.exit(1); });
