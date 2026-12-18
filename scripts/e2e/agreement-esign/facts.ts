/** Read-only DB evidence for the proof logs: a job's signing rows and their event trail. */
import fs from 'node:fs';
import path from 'node:path';
import { connect, sql } from './db';
import { PROOF_DIR } from './env';

export interface SigningFact {
  id: string; status: string; stamp_status: string | null; sign_page: number | null;
  box_x: number | null; box_y: number | null; box_w: number | null; box_h: number | null;
  original_filename: string; original_sha256: string; original_url: string; original_photo_id: string;
  signer_name: string | null; signer_designation: string | null; signer_nric_last4: string | null;
  signature_url: string | null; signature_sha256: string | null; witness_name: string | null;
  signed_url: string | null; signed_sha256: string | null; signed_photo_id: string | null;
  signed_at_device: Date | null; received_at: Date | null;
  unable_reason: string | null; unable_note: string | null; void_reason: string | null; replaced_by_id: string | null;
  client_sign_id: string | null; created_at: Date;
}

export async function signingsFor(jobId: string): Promise<SigningFact[]> {
  const pool = await connect();
  try {
    const res = await pool.request().input('job', sql.NVarChar(100), jobId).query<SigningFact>(`
      SELECT id, status, stamp_status, sign_page, box_x, box_y, box_w, box_h, original_filename, original_sha256,
             original_url, original_photo_id, signer_name, signer_designation, signer_nric_last4, signature_url,
             signature_sha256, witness_name, signed_url, signed_sha256, signed_photo_id, signed_at_device, received_at,
             unable_reason, unable_note, void_reason, replaced_by_id, client_sign_id, created_at
      FROM fc_job_agreement_signings WHERE job_id = @job ORDER BY created_at`);
    return res.recordset;
  } finally { await pool.close(); }
}

export async function eventsFor(jobId: string): Promise<Array<{ signing_id: string; event: string; actor: string | null; at: Date; detail: string | null }>> {
  const pool = await connect();
  try {
    const res = await pool.request().input('job', sql.NVarChar(100), jobId).query(`
      SELECT e.signing_id, e.event, e.actor, e.[at] AS at, e.detail FROM fc_job_agreement_signing_events e
      JOIN fc_job_agreement_signings s ON s.id = e.signing_id WHERE s.job_id = @job ORDER BY e.[at]`);
    return res.recordset;
  } finally { await pool.close(); }
}

export async function jobPairs(jobId: string): Promise<unknown> {
  const pool = await connect();
  try {
    const res = await pool.request().input('job', sql.NVarChar(100), jobId)
      .query<{ workshop_scopes: string | null; status: string | null }>('SELECT workshop_scopes, status FROM fc_detailing_jobs WHERE id = @job');
    const row = res.recordset[0];
    return { status: row?.status, pairs: row?.workshop_scopes ? JSON.parse(row.workshop_scopes) : null };
  } finally { await pool.close(); }
}

/** Writes `proof/agreement-esign/db/<name>.json`. */
export async function snapshot(name: string, jobId: string): Promise<SigningFact[]> {
  const signings = await signingsFor(jobId);
  const out = { takenAt: new Date().toISOString(), jobId, signings, events: await eventsFor(jobId), job: await jobPairs(jobId) };
  const dir = path.join(PROOF_DIR, 'db');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(out, null, 2));
  return signings;
}
