/**
 * Shared settings for the agreement e-sign end-to-end kit. Everything a run
 * writes stays under `.e2e/agreement-esign/` (state, server log, file storage)
 * or `proof/agreement-esign/` (evidence); both are git-ignored.
 */
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = process.cwd();
export const KIT_DIR = path.join(ROOT, '.e2e', 'agreement-esign');
/** Evidence root; `E2E_AGR_RUN` names a sub-run (e.g. "patched") so runs never overwrite each other. */
export const PROOF_ROOT = path.join(ROOT, 'proof', 'agreement-esign');
export const PROOF_DIR = process.env.E2E_AGR_RUN ? path.join(PROOF_ROOT, process.env.E2E_AGR_RUN) : PROOF_ROOT;
export const STATE_FILE = path.join(KIT_DIR, 'state.json');
export const STORAGE_DIR = path.join(KIT_DIR, 'storage');
export const FIXTURE_DIR = path.join(KIT_DIR, 'fixtures');
export const SERVER_LOG = path.join(PROOF_DIR, 'logs', 'server.log');
export const PORT = Number(process.env.E2E_AGR_PORT || 4120);
export const BASE_URL = `http://localhost:${PORT}`;

/** Every row this kit creates carries this prefix (names, ids, remarks). */
export const PREFIX = 'E2E-AGR';

/** Server env for the run: feature on, SharePoint off, files in the kit's own storage. */
export const RUN_ENV: Record<string, string> = {
  AGREEMENT_SIGNING_ENABLED: 'true',
  NEXT_PUBLIC_AGREEMENT_SIGNING_ENABLED: 'true',
  // Voucher forms refuse to be created without vehicle condition (409 CONDITION_REQUIRED); UAT runs with it on.
  VEHICLE_CONDITION_ENABLED: 'true',
  NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED: 'true',
  SHAREPOINT_ENABLED: 'false',
  FILE_STORAGE_ROOT: STORAGE_DIR,
  // Never send mail from a kit run: blank SMTP makes voucher Send answer 503 "Email is not set up".
  SMTP_HOST: '',
  SMTP_PASS: '',
};

export interface KitJob { id: string; plate: string; customer: string; slot: string }
export interface KitState {
  createdAt: string;
  office: { id: number; email: string; password: string; name: string };
  ccr: { id: string; webId: number; email: string; password: string; name: string };
  jobs: Record<string, KitJob>;
  /** Extra rows the journeys made that cleanup must also remove (voucher forms, etc.). */
  extra?: { voucherFormIds?: number[] };
}

export function ensureDirs(): void {
  for (const d of [KIT_DIR, PROOF_DIR, path.join(PROOF_DIR, 'logs'), FIXTURE_DIR, STORAGE_DIR]) fs.mkdirSync(d, { recursive: true });
}

export function readState(): KitState {
  if (!fs.existsSync(STATE_FILE)) throw new Error(`No kit state at ${STATE_FILE} — run "seed" first.`);
  return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as KitState;
}

export function writeState(state: KitState): void {
  ensureDirs();
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), { mode: 0o600 });
}
