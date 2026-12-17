import { fork } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const key = createHash('sha256').update(process.cwd()).digest('hex').slice(0, 12);
export const root = path.join(tmpdir(), 'fleetops-visual-' + key);
const state = path.join(root, 'server.json');

type Service = { base: string; socketPort: number; instance: string; secret: string; stopKey: string };

export async function current(): Promise<Service> {
  if (!fs.existsSync(state)) throw Error('Run visual start first');
  const service: Service = JSON.parse(fs.readFileSync(state, 'utf8'));
  const res = await fetch(service.base + '/__visual', { signal: AbortSignal.timeout(3000) });
  if (await res.text() !== service.instance) throw Error('Not our fixture server');
  return service;
}

export async function stop() {
  const service = await current();
  const res = await fetch(service.base + '/__visual', {
    method: 'POST', headers: { authorization: service.stopKey }, signal: AbortSignal.timeout(3000),
  });
  if (await res.text() !== 'stopping') throw Error('Shutdown rejected');
  for (let i = 0; i < 120; i++) {
    await delay(100);
    if (!fs.existsSync(state)) {
      console.log('Stopped', service.base, service.socketPort);
      return;
    }
  }
  throw Error('Shutdown timed out');
}

function port(name: string) {
  const value = process.env[name] ?? '0';
  if (!/^\d+$/.test(value) || Number(value) > 65535 || [4010, 4031, 3002].includes(Number(value))) {
    throw Error('Invalid or reserved ' + name);
  }
  return value;
}

export async function start() {
  if (['.env', '.env.local', '.env.development', '.env.development.local'].some(f => fs.existsSync(f))) {
    throw Error('Requires a clean fixture checkout without Next development env files');
  }
  const instance = randomUUID(), secret = randomUUID(), stopKey = randomUUID();
  const env: NodeJS.ProcessEnv = {
    HOME: process.env.HOME, PATH: process.env.PATH, NODE_ENV: 'development', TZ: 'Asia/Singapore',
    FLEETOPS_VISUAL_FIXTURES: '1', NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_PREOPEN_QC_ENABLED: '1', PREOPEN_QC_ENABLED: '1',
    JWT_SECRET: secret, INSTANCE: instance, STOP_KEY: stopKey, STATE_FILE: state,
    WEB_PORT: port('VISUAL_PORT'), SOCKET_PORT: port('VISUAL_SOCKET_PORT'),
  };
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const log = path.join(root, 'server.log');
  if (fs.existsSync(state)) throw Error('Fixture server already registered. Run visual stop first. State: ' + state);
  const fd = fs.openSync(state, 'wx', 0o600);
  const output = fs.openSync(log, 'a');
  const child = fork(path.join(__dirname, 'server.js'), [], {
    detached: true, env, execArgv: [], stdio: ['ignore', output, output, 'ipc'],
  });
  fs.closeSync(output);
  try {
    const address = await new Promise<Pick<Service, 'base' | 'socketPort'>>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Startup timeout')), 120000);
      child.once('message', msg => { clearTimeout(timer); resolve(msg as Pick<Service, 'base' | 'socketPort'>); });
      child.once('error', reject);
      child.once('exit', code => { clearTimeout(timer); reject(Error('Server exited ' + code)); });
    });
    fs.writeFileSync(fd, JSON.stringify({ ...address, secret, instance, stopKey }));
    await current();
    child.unref();
    console.log('Ready', address, log);
  } catch (error) {
    child.kill('SIGKILL');
    fs.rmSync(state, { force: true });
    throw Error('Check ' + log, { cause: error });
  } finally {
    fs.closeSync(fd);
  }
}
