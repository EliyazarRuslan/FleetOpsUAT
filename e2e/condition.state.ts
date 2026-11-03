// State handed from the condition E2E global setup to the spec and the teardown.
import fs from 'node:fs';
import path from 'node:path';
import type { FxMobileUser } from './db/conditionFixtures';

export interface ConditionE2EState {
  run: string;
  serverPid: number | null;
  serverLog: string;
  ccr: FxMobileUser;
  plate: string;
}

export const STATE_FILE = path.resolve(__dirname, '..', 'test-results', 'condition-e2e-state.json');

export function writeState(state: ConditionE2EState): void {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), { mode: 0o600 });
}

export function readState(): ConditionE2EState | null {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as ConditionE2EState;
  } catch {
    return null;
  }
}

export const enabled = () => process.env.E2E_CONDITION === '1';
