/**
 * Leftover census and cleanup for the kit's UAT test data. Only rows that
 * carry the kit's ids are touched: jobs `E2E-AGR-*`, the kit's two web users
 * and its mobile user (by their fixed e2e-agr-*@example.com emails), and rows
 * that reference those ids. The census lists every table/column that still
 * references them, so nothing the app wrote on the side goes unnoticed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { assertUatTarget, connect, sql } from './db';
import { KIT_DIR, PROOF_DIR, PREFIX, STATE_FILE, STORAGE_DIR } from './env';

type Pool = sql.ConnectionPool;
const JOB_LIKE = `${PREFIX}-%`;
const EMAIL_LIKE = 'e2e-agr-%@example.com';
/** Kit plates are E2EAGR<key>; rows the app keys by plate (readings, conditions, vouchers) carry it. */
const PLATE_LIKE = 'E2EAGR%';
const PLATE_COLS = /^(vehicle_number|vehicle_no)$|plate/i;

interface Ids { jobIds: string[]; webIds: number[]; mobileIds: string[] }

async function kitIds(pool: Pool): Promise<Ids> {
  const jobs = await pool.request().input('j', sql.NVarChar(100), JOB_LIKE).query<{ id: string }>('SELECT id FROM fc_detailing_jobs WHERE id LIKE @j');
  const web = await pool.request().input('e', sql.VarChar(255), EMAIL_LIKE).query<{ id: number }>('SELECT id FROM users WHERE email LIKE @e');
  const mob = await pool.request().input('e', sql.NVarChar(255), EMAIL_LIKE).query<{ id: string }>('SELECT id FROM mobile_users WHERE email LIKE @e');
  return { jobIds: jobs.recordset.map(r => r.id), webIds: web.recordset.map(r => r.id), mobileIds: mob.recordset.map(r => r.id) };
}

const TEXT_TYPES = new Set(['nvarchar', 'varchar', 'nchar', 'char']);
const INT_USER_COLS = /^(user_id|uploaded_by_user_id|dispatched_by_user_id|created_by_user_id|actor_user_id|updated_by_user_id|approved_by_user_id|requested_by_user_id)$/i;

/** Every (table, column, count) that references a kit id. */
export async function census(pool: Pool, ids: Ids): Promise<Array<{ table: string; column: string; rows: number }>> {
  const cols = await pool.request().query<{ t: string; c: string; d: string; len: number | null }>(`
    SELECT c.TABLE_NAME t, c.COLUMN_NAME c, c.DATA_TYPE d, c.CHARACTER_MAXIMUM_LENGTH len
    FROM INFORMATION_SCHEMA.COLUMNS c JOIN INFORMATION_SCHEMA.TABLES tb ON tb.TABLE_NAME = c.TABLE_NAME AND tb.TABLE_TYPE = 'BASE TABLE'
    WHERE c.TABLE_SCHEMA = 'dbo'`);
  const out: Array<{ table: string; column: string; rows: number }> = [];
  for (const { t, c, d, len } of cols.recordset) {
    const req = pool.request();
    let where = '';
    if (TEXT_TYPES.has(d) && PLATE_COLS.test(c)) {
      req.input('pl', sql.NVarChar(50), PLATE_LIKE);
      where = `[${c}] LIKE @pl`;
    } else if (TEXT_TYPES.has(d) && (len === -1 || (len ?? 0) >= 7)) {
      const idCol = /(^id$|_id$|^case_id$|^booking_id$|^ref$|consumed_ref|^actor$|email|^created_by$|^voided_by$|by$)/i.test(c);
      if (!idCol) continue;
      req.input('j', sql.NVarChar(200), JOB_LIKE).input('e', sql.NVarChar(200), EMAIL_LIKE)
        .input('m', sql.NVarChar(200), ids.mobileIds[0] ?? '__none__')
        .input('mm', sql.NVarChar(200), `mobile:${ids.mobileIds[0] ?? '__none__'}`)
        .input('jj', sql.NVarChar(200), `job:${PREFIX}-%`);
      where = `[${c}] LIKE @j OR [${c}] LIKE @e OR [${c}] = @m OR [${c}] = @mm OR [${c}] LIKE @jj`;
    } else if (d === 'int' && INT_USER_COLS.test(c) && ids.webIds.length > 0) {
      where = `[${c}] IN (${ids.webIds.map(Number).join(',')})`;
    } else continue;
    try {
      const r = await req.query<{ n: number }>(`SELECT COUNT(*) n FROM [${t}] WITH (NOLOCK) WHERE ${where}`);
      if (r.recordset[0].n > 0) out.push({ table: t, column: c, rows: r.recordset[0].n });
    } catch (e) {
      console.error(`[e2e-agr] census skip ${t}.${c}: ${(e as Error).message}`);
    }
  }
  return out;
}

/** Photo ids the kit's rows point at (job photo_urls, signings, kit uploaders). */
async function photoIds(pool: Pool, ids: Ids): Promise<string[]> {
  const found = new Set<string>();
  const add = (text: string | null) => { for (const m of (text ?? '').matchAll(/\/api\/uploads\/([A-Za-z0-9_-]{6,100})/g)) found.add(m[1]); };
  const jobs = await pool.request().input('j', sql.NVarChar(100), JOB_LIKE).query<{ photo_urls: string | null; workshop_scopes: string | null; checklist_photos: string | null }>(
    'SELECT photo_urls, workshop_scopes, checklist_photos FROM fc_detailing_jobs WHERE id LIKE @j');
  for (const r of jobs.recordset) { add(r.photo_urls); add(r.workshop_scopes); add(r.checklist_photos); }
  const sg = await pool.request().input('j', sql.NVarChar(100), JOB_LIKE).query<Record<string, string | null>>(
    `IF OBJECT_ID('fc_job_agreement_signings') IS NOT NULL
       SELECT original_photo_id, signed_photo_id, original_url, signed_url, signature_url FROM fc_job_agreement_signings WHERE job_id LIKE @j`);
  for (const r of sg.recordset ?? []) {
    for (const k of ['original_photo_id', 'signed_photo_id']) if (r[k]) found.add(r[k] as string);
    for (const k of ['original_url', 'signed_url', 'signature_url']) add(r[k]);
  }
  if (ids.webIds.length > 0) {
    const up = await pool.request().query<{ id: string }>(`SELECT id FROM photos WHERE uploaded_by_user_id IN (${ids.webIds.map(Number).join(',')})`);
    for (const r of up.recordset) found.add(r.id);
  }
  return [...found];
}

export async function report(): Promise<void> {
  assertUatTarget();
  const pool = await connect();
  try {
    const ids = await kitIds(pool);
    const rows = await census(pool, ids);
    const result = { at: new Date().toISOString(), ids: { jobs: ids.jobIds.length, webUsers: ids.webIds.length, mobileUsers: ids.mobileIds.length }, photos: (await photoIds(pool, ids)).length, references: rows };
    fs.mkdirSync(path.join(PROOF_DIR, 'logs'), { recursive: true });
    fs.mkdirSync(path.join(PROOF_DIR, 'logs'), { recursive: true });
    fs.appendFileSync(path.join(PROOF_DIR, 'logs', 'census.log'), JSON.stringify(result) + '\n');
    console.log(JSON.stringify(result, null, 2));
  } finally { await pool.close(); }
}

async function del(pool: Pool, label: string, query: string, bind: (r: sql.Request) => sql.Request = r => r): Promise<void> {
  const res = await bind(pool.request()).query(query);
  console.log(`deleted ${res.rowsAffected.reduce((a, b) => a + b, 0)} ${label}`);
}

export async function cleanup(): Promise<void> {
  assertUatTarget();
  const pool = await connect();
  try {
    const ids = await kitIds(pool);
    const photos = await photoIds(pool, ids);
    const j = (r: sql.Request) => r.input('j', sql.NVarChar(100), JOB_LIKE);
    const webList = ids.webIds.length ? ids.webIds.map(Number).join(',') : 'NULL';
    const mob = (r: sql.Request) => r.input('m', sql.NVarChar(100), ids.mobileIds[0] ?? '__none__');
    await del(pool, 'signing events', `IF OBJECT_ID('fc_job_agreement_signing_events') IS NOT NULL DELETE e FROM fc_job_agreement_signing_events e JOIN fc_job_agreement_signings s ON s.id = e.signing_id WHERE s.job_id LIKE @j`, j);
    await del(pool, 'signings', `IF OBJECT_ID('fc_job_agreement_signings') IS NOT NULL DELETE FROM fc_job_agreement_signings WHERE job_id LIKE @j`, j);
    const pl = (r: sql.Request) => r.input('pl', sql.NVarChar(50), PLATE_LIKE);
    const kitConditions = `SELECT id FROM fc_vehicle_conditions WHERE vehicle_number LIKE @pl`;
    await del(pool, 'condition marks', `DELETE FROM fc_vehicle_condition_marks WHERE condition_id IN (${kitConditions})`, pl);
    await del(pool, 'condition photos', `DELETE FROM fc_vehicle_condition_photos WHERE condition_id IN (${kitConditions})`, pl);
    await del(pool, 'damage assessments', `DELETE FROM fc_damage_assessments WHERE vehicle_number LIKE @pl`, pl);
    await del(pool, 'conditions', `DELETE FROM fc_vehicle_conditions WHERE vehicle_number LIKE @pl`, pl);
    await del(pool, 'voucher forms', `DELETE FROM fc_vehicle_voucher_forms WHERE job_id LIKE @j OR vehicle_number LIKE @pl`, r => pl(j(r)));
    await del(pool, 'vehicle readings', `DELETE FROM fc_vehicle_readings WHERE vehicle_no LIKE @pl`, pl);
    await del(pool, 'reading photos', `DELETE FROM fc_vehicle_reading_photos WHERE mobile_user_id = @m`, mob);
    await del(pool, 'mobile dispatches', `DELETE FROM fc_mobile_dispatches WHERE case_id LIKE @j OR mobile_user_id = @m`, r => mob(j(r)));
    for (let i = 0; i < photos.length; i += 100) {
      const chunk = photos.slice(i, i + 100);
      const req = pool.request();
      chunk.forEach((id, k) => req.input(`p${k}`, sql.NVarChar(100), id));
      const res = await req.query(`DELETE FROM photos WHERE id IN (${chunk.map((_, k) => `@p${k}`).join(',')})`);
      console.log(`deleted ${res.rowsAffected[0]} photos`);
    }
    await del(pool, 'jobs', `DELETE FROM fc_detailing_jobs WHERE id LIKE @j`, j);
    await del(pool, 'mobile users', `DELETE FROM mobile_users WHERE id = @m`, mob);
    await del(pool, 'web users', `DELETE FROM users WHERE id IN (${webList})`);
    const left = await census(pool, await kitIds(pool));
    console.log('remaining references (audit/log tables are kept on purpose):', JSON.stringify(left));
    fs.mkdirSync(path.join(PROOF_DIR, 'logs'), { recursive: true });
    fs.appendFileSync(path.join(PROOF_DIR, 'logs', 'census.log'), JSON.stringify({ at: new Date().toISOString(), afterCleanup: left }) + '\n');
  } finally { await pool.close(); }
  fs.rmSync(STORAGE_DIR, { recursive: true, force: true });
  for (const f of ['state.json', 'auth-office.json', 'auth-phone.json']) fs.rmSync(path.join(KIT_DIR, f), { force: true });
  console.log(`removed ${STORAGE_DIR} and the kit state (${path.basename(STATE_FILE)}, saved sessions)`);
}
