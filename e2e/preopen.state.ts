// State handed from the pre-open E2E global setup to the spec and the teardown.
// Pure file I/O: importing this module opens no DB connection.
import fs from 'node:fs';
import path from 'node:path';
import type { FxMobileUser, FxStaffUser, SettingSnapshot } from './db/preopenFixtures';

/** Fresh `E2E####X` plates, each with a `vehicles` row created for this run. */
export interface PreopenE2EPlates {
  /** The full flow: Stage 1 → prep → QC pass → open leg → check-out consumes. */
  test: string;
  /** Warn mode: a check-out with no check goes ahead with a warning. */
  warn: string;
  /** Block mode: a check-out with no check is refused, then overridden. */
  block: string;
  /** A passed check that a rental check-in lapses. */
  lapse: string;
}

export interface PreopenE2EState {
  run: string;
  serverPid: number | null;
  serverLog: string;
  /** Field user who files Stage 1 and the rental open leg on the phone. */
  ccr: FxMobileUser;
  /** Office (cce): prep actions, workshop, vehicle status, check-out / check-in. */
  cce: FxStaffUser;
  /** QC Lead (qc_lead): verifies and signs Ready for Delivery. */
  qcLead: FxStaffUser;
  /** Manager (manager + cce): waives an action and overrides a blocked check-out. */
  manager: FxStaffUser;
  plates: PreopenE2EPlates;
  /** `preopen.enforcement` before the run (null = no row); teardown puts it back. */
  priorEnforcement: SettingSnapshot | null;
}

export const STATE_FILE = path.resolve(__dirname, '..', 'test-results', 'preopen-e2e-state.json');

export function writeState(state: PreopenE2EState): void {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), { mode: 0o600 });
}

export function readState(): PreopenE2EState | null {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as PreopenE2EState;
  } catch {
    return null;
  }
}

export const enabled = () => process.env.E2E_PREOPEN === '1';
