// Reads a Limousine (bookings) or Chauffeur (fc_chauffeur_jobs) job with its
// saved charges, cancellation and the account's Maximo customer number — the
// facts the invoice draft is built from.
import { z } from 'zod';
import { sql } from '@/lib/db';
import { chauffeurJobStatus } from '@/lib/chauffeurJobs';
import type { CancellationPercent, ChargeLine, ChargeType } from '@/lib/limousineCharges';
import { isAutoCompleteDue, parseLimousineNotes, tripLinesOf } from '@/lib/limousineTrip';
import type { InvoiceJobFacts } from '@/lib/limoInvoice/draft';
import type { InvoiceJobKind } from '@/lib/limoInvoice/types';
import { CHAUFFEUR_COLUMNS, toChauffeurJob, type ChauffeurRow } from '@/server/chauffeurJobs';
import { isMissingTable } from '@/server/limousineOptions';
import { findAccountMxCustomer } from './store';

type Executor = { request: () => sql.Request };

export interface LoadedInvoiceJob {
  facts: InvoiceJobFacts;
  accountId: string | null;
  accountName: string;
}

interface ChargeRow { charge_type: string; description: string | null; amount: number }

const toLines = (rows: readonly ChargeRow[]): ChargeLine[] =>
  rows.map((r) => ({ chargeType: r.charge_type as ChargeType, description: r.description ?? '', amount: Number(r.amount).toFixed(2) }));

const toCancellation = (percent: number | null | undefined): CancellationPercent | null =>
  (percent === 0 || percent === 50 || percent === 100 ? percent : null);

const isUuid = (id: string): boolean => z.string().uuid().safeParse(id).success;

async function limousineCancellation(executor: Executor, jobId: string): Promise<CancellationPercent | null> {
  try {
    const r = await executor.request().input('id', sql.UniqueIdentifier, jobId)
      .query<{ charge_percent: number }>('SELECT charge_percent FROM dbo.fc_limousine_job_cancellations WHERE booking_id = @id');
    return toCancellation(r.recordset[0]?.charge_percent);
  } catch (error) {
    // The cancellations table is a later migration — without it no job is cancelled.
    if (isMissingTable(error)) return null;
    throw error;
  }
}

interface BookingRow { status: string; notes: string | null; start_date: string; end_date: string | null; customer_code: string | null; customer_name: string | null }

async function loadLimousineJob(executor: Executor, jobId: string, now: Date): Promise<LoadedInvoiceJob | null> {
  const found = await executor.request().input('id', sql.UniqueIdentifier, jobId).query<BookingRow>(`
    SELECT status, notes, CONVERT(varchar(10), start_date, 23) AS start_date, CONVERT(varchar(10), end_date, 23) AS end_date,
           customer_code, customer_name
    FROM bookings WHERE id = @id`);
  const job = found.recordset[0];
  // Only limousine jobs (they carry trip lines) are invoiced here.
  if (!job || !tripLinesOf(job.notes).length) return null;

  const charges = await executor.request().input('id', sql.UniqueIdentifier, jobId)
    .query<ChargeRow>('SELECT charge_type, description, amount FROM dbo.fc_limousine_job_charges WHERE booking_id = @id ORDER BY line_no');
  const parsed = parseLimousineNotes(job.notes);
  const stored = job.status.toUpperCase();
  // Completed = stored so, or past its auto-complete time but not yet swept.
  const completed = stored === 'COMPLETED' || (stored === 'PENDING' && isAutoCompleteDue(job.notes, job.start_date, now, job.end_date));
  return {
    accountId: job.customer_code,
    accountName: job.customer_name ?? '',
    facts: {
      kind: 'LIMOUSINE',
      jobCode: parsed.jobCode,
      serviceType: parsed.serviceType,
      jobDate: job.start_date,
      completed,
      mxCustomer: await findAccountMxCustomer(executor, job.customer_code),
      cancellation: await limousineCancellation(executor, jobId),
      lines: toLines(charges.recordset),
    },
  };
}

async function loadChauffeurJob(executor: Executor, jobId: string, now: Date): Promise<LoadedInvoiceJob | null> {
  const found = await executor.request().input('id', sql.UniqueIdentifier, jobId)
    .query<ChauffeurRow>(`SELECT ${CHAUFFEUR_COLUMNS} FROM dbo.fc_chauffeur_jobs WHERE id = @id`);
  const row = found.recordset[0];
  if (!row) return null;
  const job = toChauffeurJob(row);
  const charges = await executor.request().input('id', sql.UniqueIdentifier, jobId)
    .query<ChargeRow>('SELECT charge_type, description, amount FROM dbo.fc_chauffeur_job_charges WHERE job_id = @id ORDER BY line_no');
  return {
    accountId: job.accountId || null,
    accountName: job.accountName,
    facts: {
      kind: 'CHAUFFEUR',
      jobCode: job.jobCode,
      serviceType: null,
      jobDate: job.jobDate,
      completed: chauffeurJobStatus(job, now) === 'COMPLETED',
      mxCustomer: await findAccountMxCustomer(executor, job.accountId || null),
      cancellation: toCancellation(row.cancellation_percent),
      lines: toLines(charges.recordset),
    },
  };
}

/** The job's invoice facts, or null when there is no such Limousine / Chauffeur job. */
export async function loadInvoiceJob(executor: Executor, kind: InvoiceJobKind, jobId: string, now: Date = new Date()): Promise<LoadedInvoiceJob | null> {
  if (!isUuid(jobId)) return null;
  return kind === 'CHAUFFEUR' ? loadChauffeurJob(executor, jobId, now) : loadLimousineJob(executor, jobId, now);
}
