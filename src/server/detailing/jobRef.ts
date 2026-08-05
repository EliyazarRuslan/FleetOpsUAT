// Job reference numbers (the CR* identity a job carries on the board, the
// short link /j/[ref] and the mobile `{jobRef}-NN` visit number).
//
// Every ref is `<PREFIX><zero-padded sequence>`, drawn from a SQL SEQUENCE so
// two concurrent callers can never mint the same number:
//
//   CRSVC / CRBD / CRRTL — 5 digits (CRSVC00184), the historical width
//   CRSR                 — 7 digits (CRSR0000001), Recovery/Breakdown jobs
//
import { getPool } from '@/lib/db';

export type JobRefPrefix = 'CRSVC' | 'CRBD' | 'CRRTL' | 'CRSR';

interface JobRefSpec {
  readonly sequence: string;
  readonly pad: number;
}

/** Prefix → sequence. Sequence names are INTERPOLATED into SQL (they are
 *  identifiers, which cannot be parameterised), so this frozen map is the
 *  security boundary: a name reaches the database only by appearing here.
 *  Never build a sequence name from a request value. */
const JOB_REF_SEQUENCES: Readonly<Record<JobRefPrefix, JobRefSpec>> = Object.freeze({
  CRSVC: Object.freeze({ sequence: 'seq_crsvc_job_ref', pad: 5 }),
  CRBD: Object.freeze({ sequence: 'seq_crbd_job_ref', pad: 5 }),
  CRRTL: Object.freeze({ sequence: 'seq_crrtl_job_ref', pad: 5 }),
  CRSR: Object.freeze({ sequence: 'seq_crsr_job_ref', pad: 7 }),
});

/** Prefixes whose sequence has been checked in this process. */
const ensured = new Set<JobRefPrefix>();

async function ensureSequence(prefix: JobRefPrefix, sequence: string): Promise<void> {
  if (ensured.has(prefix)) return;
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.sequences WHERE name = '${sequence}')
      CREATE SEQUENCE ${sequence} AS INT START WITH 1 INCREMENT BY 1;
  `);
  ensured.add(prefix);
}

/** Mint the next job ref for `prefix`. Creates the backing sequence on first
 *  use, so a fresh environment needs no manual migration step. */
export async function nextJobRef(prefix: JobRefPrefix): Promise<string> {
  const spec = JOB_REF_SEQUENCES[prefix];
  if (!spec) throw new Error(`Unknown job ref prefix: ${prefix}`);

  await ensureSequence(prefix, spec.sequence);

  const pool = await getPool();
  const res = await pool
    .request()
    .query<{ next: number }>(`SELECT NEXT VALUE FOR ${spec.sequence} AS next`);
  const seqNum = res.recordset[0]?.next ?? 1;
  return `${prefix}${String(seqNum).padStart(spec.pad, '0')}`;
}
