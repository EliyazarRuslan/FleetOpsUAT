/**
 * Creates the kit's test data on UAT: one office user (super_admin, random
 * password), one CCR mobile user, and Open Rental jobs dated today (SGT) with
 * the CCR on the Open Rental leg. Every row is labelled `E2E-AGR`.
 * Credentials live only in `.e2e/agreement-esign/state.json` (mode 600).
 */
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { assertUatTarget, connect, sql } from './db';
import { PREFIX, STATE_FILE, writeState, type KitJob, type KitState } from './env';

const OFFICE_EMAIL = 'e2e-agr-office@example.com';
const CCR_EMAIL = 'e2e-agr-ccr@example.com';
const CCR_NAME = `${PREFIX} CCR`;

/**
 * Job keys and planner lanes. A/B/C sit in time-slot lanes with an Open Rental
 * visit — the shape real UAT jobs with a delivered Open Rental leg have; the
 * phone opens them in the detailing form (Delivered lives there). D sits in
 * the OPEN_RENTAL lane, which the phone routes to the Rentals hand-out flow.
 * A = sign flow, B = can't-get-signature, C = voucher check, D = lane routing probe.
 */
const JOBS = [
  { key: 'A', slot: '0930' }, { key: 'B', slot: '1130' }, { key: 'C', slot: '1330' }, { key: 'D', slot: 'OPEN_RENTAL' },
] as const;

export function sgToday(now = new Date()): string {
  return new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
}

const password = () => `E2e!${randomBytes(12).toString('base64url')}`;

/** A web account; the phone signs in through the web login too (src/lib/mobile/auth.tsx). */
export async function insertWebUser(
  pool: sql.ConnectionPool, email: string, name: string, role: 'super_admin' | 'ccr', pwd: string,
): Promise<number> {
  const res = await pool.request()
    .input('email', sql.VarChar(255), email)
    .input('hash', sql.VarChar(255), await bcrypt.hash(pwd, 12))
    .input('name', sql.NVarChar(255), name)
    .input('role', sql.VarChar(50), role)
    .query<{ id: number }>(`
      INSERT INTO users (email, password_hash, full_name, role, status, must_change_password, failed_login_count)
      OUTPUT INSERTED.id
      VALUES (@email, @hash, @name, @role, 'active', 0, 0)`);
  return res.recordset[0].id;
}

async function insertCcr(pool: sql.ConnectionPool, pwd: string): Promise<string> {
  const id = `mu_e2eagr_${randomBytes(8).toString('hex')}`;
  await pool.request()
    .input('id', sql.NVarChar(100), id)
    .input('email', sql.NVarChar(255), CCR_EMAIL)
    .input('hash', sql.NVarChar(255), await bcrypt.hash(pwd, 12))
    .input('name', sql.NVarChar(255), CCR_NAME)
    .query(`INSERT INTO mobile_users (id, email, password_hash, full_name, role, active, created_at, updated_at)
            VALUES (@id, @email, @hash, @name, 'FIELD_OFFICER', 1, GETDATE(), GETDATE())`);
  return id;
}

async function insertJob(pool: sql.ConnectionPool, key: string, slot: string, stamp: string): Promise<KitJob> {
  const id = `${PREFIX}-${stamp}-${key}`;
  const plate = `E2EAGR${key}`;
  const customer = `${PREFIX} Customer ${key}`;
  const pairs = [{
    workshop: '', scope: 'Open Rental', seq: 1, ccr: CCR_NAME, ccrEmail: CCR_EMAIL, dispatchedAt: new Date().toISOString(),
  }];
  await pool.request()
    .input('id', sql.NVarChar(100), id)
    .input('date', sql.Date, sgToday())
    .input('plate', sql.NVarChar(50), plate)
    .input('customer', sql.NVarChar(255), customer)
    .input('email', sql.NVarChar(255), `e2e-agr-customer-${key.toLowerCase()}@example.com`)
    .input('pairs', sql.NVarChar(sql.MAX), JSON.stringify(pairs))
    .input('slot', sql.NVarChar(50), slot)
    .input('remarks', sql.NVarChar(sql.MAX), `${PREFIX} automated end-to-end test job — safe to delete.`)
    .query(`
      INSERT INTO fc_detailing_jobs
        (id, job_date, time_slot, slot_order, job_scope, vehicle_number, vehicle_model, company, username,
         user_email, contact_number, address, remarks, status, workshop_scopes, created_at, updated_at)
      VALUES
        (@id, @date, @slot, 999, 'Open Rental', @plate, 'E2E TEST CAR', '${PREFIX} Test Co', @customer,
         @email, '00000000', '${PREFIX} test address', @remarks, 'PENDING', @pairs, GETDATE(), GETDATE())`);
  return { id, plate, customer, slot };
}

/** The CCE's dispatch row: the phone's Jobs feed lists only dispatched jobs for a CCR. */
export async function insertDispatch(pool: sql.ConnectionPool, jobId: string, mobileUserId: string, officeId: number): Promise<string> {
  const id = `md_e2eagr_${randomBytes(8).toString('hex')}`;
  await pool.request()
    .input('id', sql.NVarChar(100), id)
    .input('job', sql.NVarChar(100), jobId)
    .input('mu', sql.NVarChar(100), mobileUserId)
    .input('by', sql.Int, officeId)
    .query(`INSERT INTO fc_mobile_dispatches (id, case_type, case_id, mobile_user_id, status, dispatched_by_user_id, dispatched_at, notes, created_at, updated_at)
            VALUES (@id, 'DETAILING', @job, @mu, 'DISPATCHED', @by, GETDATE(), '${PREFIX} test dispatch', GETDATE(), GETDATE())`);
  return id;
}

export async function seed(): Promise<KitState> {
  assertUatTarget();
  if (fs.existsSync(STATE_FILE)) throw new Error(`State already exists at ${STATE_FILE} — run "cleanup" first.`);
  const pool = await connect();
  try {
    const clash = await pool.request()
      .input('o', sql.VarChar(255), OFFICE_EMAIL).input('c', sql.NVarChar(255), CCR_EMAIL)
      .query(`SELECT (SELECT COUNT(*) FROM users WHERE email IN (@o, @c)) + (SELECT COUNT(*) FROM mobile_users WHERE email = @c) AS n`);
    if (clash.recordset[0].n > 0) throw new Error('E2E-AGR users already exist — run "cleanup" (it removes leftovers by prefix).');
    const officePwd = password();
    const ccrPwd = password();
    const officeId = await insertWebUser(pool, OFFICE_EMAIL, `${PREFIX} Office`, 'super_admin', officePwd);
    const ccrWebId = await insertWebUser(pool, CCR_EMAIL, CCR_NAME, 'ccr', ccrPwd);
    const ccrId = await insertCcr(pool, ccrPwd);
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(2, 12);
    const jobs: Record<string, KitJob> = {};
    for (const { key, slot } of JOBS) {
      jobs[key] = await insertJob(pool, key, slot, stamp);
      await insertDispatch(pool, jobs[key].id, ccrId, officeId);
    }
    const state: KitState = {
      createdAt: new Date().toISOString(),
      office: { id: officeId, email: OFFICE_EMAIL, password: officePwd, name: `${PREFIX} Office` },
      ccr: { id: ccrId, webId: ccrWebId, email: CCR_EMAIL, password: ccrPwd, name: CCR_NAME },
      jobs,
    };
    writeState(state);
    return state;
  } finally {
    await pool.close();
  }
}
