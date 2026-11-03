// State handed from the vendor E2E global setup to the spec and the teardown.
import fs from 'node:fs';
import path from 'node:path';
import type { FxReleased, FxVendor } from './db/fixtures';

export interface VendorE2EState {
  run: string;
  staffUserId: number;
  serverPid: number | null;
  serverLog: string;
  vendorA: FxVendor;
  vendorB: FxVendor;
  vendorLock: FxVendor;
  job: FxReleased;
}

export const STATE_FILE = path.resolve(__dirname, '..', 'test-results', 'vendor-e2e-state.json');

export function writeState(state: VendorE2EState): void {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), { mode: 0o600 });
}

export function readState(): VendorE2EState | null {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as VendorE2EState;
  } catch {
    return null;
  }
}

export const enabled = () => process.env.E2E_VENDOR === '1';
