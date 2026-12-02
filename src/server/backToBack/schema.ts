// Back-To-Back ledger storage (context 2026-12-02 §Data). The app never runs
// this DDL; scripts/add-back-to-back-table.ts does. The table's presence is the
// feature switch: every Back-To-Back path answers BACK_TO_BACK_NOT_SET_UP until
// hasBackToBackTable() is true (cached true-only, like the vehicle condition
// guard). Purely additive: one new table, nothing existing is altered.
//
// created_by_mobile_user_id is NVARCHAR(100), not the INT the spec listed:
// mobile_users.id is an NVARCHAR(100) cuid. client_request_id (Task 3) is the
// phone's uuid for the confirm, so a retried confirm replays the same row.
import type { sql } from '@/lib/db';
import { BACK_TO_BACK_CLOSED_HOW, BACK_TO_BACK_REASON_CODES, BACK_TO_BACK_STATUSES } from '@/lib/backToBack/types';

type Executor = { request: () => sql.Request };

/** IN-list built from the TS vocabulary so DB CHECKs cannot drift from it. */
const inList = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(',');

const indexGuard = (name: string) =>
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${name}' AND object_id = OBJECT_ID('fc_back_to_back'))`;

export const BACK_TO_BACK_DDL: readonly string[] = [
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_back_to_back')
   CREATE TABLE fc_back_to_back (
     id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
     source_job_id NVARCHAR(100) NOT NULL,
     source_pair_seq INT NOT NULL,
     b_job_id NVARCHAR(100) NULL,
     customer_vehicle NVARCHAR(20) NOT NULL,
     planned_vehicle NVARCHAR(20) NOT NULL,
     actual_vehicle NVARCHAR(20) NOT NULL,
     customer_code NVARCHAR(50) NULL,
     company NVARCHAR(200) NOT NULL,
     reason NVARCHAR(30) NOT NULL,
     reason_text NVARCHAR(500) NULL,
     remark NVARCHAR(500) NULL,
     photo_url NVARCHAR(400) NULL,
     gps_lat DECIMAL(9,6) NULL,
     gps_lng DECIMAL(9,6) NULL,
     created_by_mobile_user_id NVARCHAR(100) NOT NULL,
     created_by_name NVARCHAR(200) NOT NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_b2b_created DEFAULT GETDATE(),
     status NVARCHAR(12) NOT NULL CONSTRAINT DF_fc_b2b_status DEFAULT 'OPEN',
     closed_how NVARCHAR(12) NULL,
     closed_at DATETIME2 NULL,
     closed_by NVARCHAR(200) NULL,
     chain_root_id INT NULL,
     undone_at DATETIME2 NULL,
     undone_by NVARCHAR(200) NULL,
     undo_reason NVARCHAR(500) NULL,
     client_request_id NVARCHAR(64) NULL,
     CONSTRAINT CK_fc_b2b_status CHECK (status IN (${inList(BACK_TO_BACK_STATUSES)})),
     CONSTRAINT CK_fc_b2b_reason CHECK (reason IN (${inList(BACK_TO_BACK_REASON_CODES)})),
     CONSTRAINT CK_fc_b2b_closed_how CHECK (closed_how IS NULL OR closed_how IN (${inList(BACK_TO_BACK_CLOSED_HOW)})),
     CONSTRAINT CK_fc_b2b_photo_url CHECK (photo_url IS NULL OR photo_url LIKE '/uploads/%')
   )`,
  `${indexGuard('IX_fc_b2b_status')}
   CREATE INDEX IX_fc_b2b_status ON fc_back_to_back (status)`,
  `${indexGuard('IX_fc_b2b_source_job')}
   CREATE INDEX IX_fc_b2b_source_job ON fc_back_to_back (source_job_id)`,
  `${indexGuard('IX_fc_b2b_b_job')}
   CREATE INDEX IX_fc_b2b_b_job ON fc_back_to_back (b_job_id)`,
  // Idempotent confirm: one row per (CCR, clientRequestId). Before the
  // readiness index below, so "last index exists" still means the script ran.
  `${indexGuard('UX_fc_b2b_client_request')}
   CREATE UNIQUE INDEX UX_fc_b2b_client_request ON fc_back_to_back (created_by_mobile_user_id, client_request_id)
   WHERE client_request_id IS NOT NULL`,
  // OPEN-only lookups run inside every Submit Job / confirm transaction
  // (ledger.openBackToBackByRole / openBackToBackForJob): a tiny seek, no scan.
  `${indexGuard('IX_fc_b2b_b_job_open')}
   CREATE INDEX IX_fc_b2b_b_job_open ON fc_back_to_back (b_job_id) WHERE status = 'OPEN'`,
  `${indexGuard('IX_fc_b2b_source_job_open')}
   CREATE INDEX IX_fc_b2b_source_job_open ON fc_back_to_back (source_job_id) WHERE status = 'OPEN'`,
  `${indexGuard('IX_fc_b2b_planned_status')}
   CREATE INDEX IX_fc_b2b_planned_status ON fc_back_to_back (planned_vehicle, status)`,
];

/** The last statement's index: if it exists, the whole script ran (readiness check). */
const LAST_INDEX = 'IX_fc_b2b_planned_status';

let tableReady = false;
let warned = false;

export function resetBackToBackTableCache(): void {
  tableReady = false;
  warned = false;
}

/** True once scripts/add-back-to-back-table.ts has run. Cached true-only, so a later migration is picked up live. */
export async function hasBackToBackTable(executor: Executor): Promise<boolean> {
  if (tableReady) return true;
  const r = await executor.request().query<{ ready: number }>(`
    SELECT CASE
      WHEN OBJECT_ID('fc_back_to_back') IS NOT NULL
       AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${LAST_INDEX}'
                   AND object_id = OBJECT_ID('fc_back_to_back'))
      THEN 1 ELSE 0 END AS ready`);
  tableReady = Number(r.recordset[0]?.ready ?? 0) === 1;
  if (!tableReady && !warned) {
    warned = true;
    console.error('[back-to-back] table missing — run npx tsx scripts/add-back-to-back-table.ts');
  }
  return tableReady;
}
