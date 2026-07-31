// Vehicle History source — LTA inspections and their documents.
//
// Two rows types, one event stream: the inspection window opening
// (`fc_lta_inspections.inspection_open_date`) and every document filed against
// it (`fc_lta_inspection_documents`, created by the create-lta-documents-table
// migration). The documents table is created lazily, so its existence is
// guarded the same way the detailing action log is.
import { getReadPool, sql } from '@/lib/db';
import type { SourceStats, TimeRange, VehicleHistorySource, VehicleRef, VehicleTimelineEvent } from '../types';
import { ROW_CAP, compact, detailLine, event, metaOf, oneLine, rowsOf, toIso } from '../util';

const LINK = '/lta-inspections';

interface InspectionRow {
  id: string;
  status: string | null;
  inspection_open_date: Date | null;
  inspection_due_date: Date | null;
  road_tax_expiry: string | null;
  days_left: number | null;
  remarks: string | null;
}

interface DocumentRow {
  id: string;
  doc_type: string | null;
  original_name: string | null;
  size_bytes: number | null;
  created_at: Date | null;
  uploader: string | null;
}

const SELECT_DOCUMENTS = `
  IF OBJECT_ID('fc_lta_inspection_documents', 'U') IS NOT NULL
    SELECT TOP (${ROW_CAP})
           d.id, d.doc_type, d.original_name, d.size_bytes, d.created_at,
           u.full_name AS uploader
    FROM fc_lta_inspection_documents d
    LEFT JOIN users u ON u.id = d.uploaded_by_user_id
    WHERE d.lta_inspection_id IN (SELECT id FROM fc_lta_inspections WHERE vehicle_number = @plate)
      AND d.created_at >= @from AND d.created_at < @to
    ORDER BY d.created_at DESC
`;

export const ltaSource: VehicleHistorySource = {
  type: 'lta',

  async fetch(ref: VehicleRef, range: TimeRange): Promise<VehicleTimelineEvent[]> {
    const pool = await getReadPool();
    const bind = () => pool.request()
      .input('plate', sql.NVarChar(50), ref.vehicleNumber)
      .input('from', sql.DateTime2, range.from)
      .input('to', sql.DateTime2, range.to);

    const [inspections, documents] = await Promise.all([
      bind().query<InspectionRow>(`
        SELECT TOP (${ROW_CAP})
               id, status, inspection_open_date, inspection_due_date,
               road_tax_expiry, days_left, remarks
        FROM fc_lta_inspections
        WHERE vehicle_number = @plate
          AND inspection_open_date >= @from AND inspection_open_date < @to
        ORDER BY inspection_open_date DESC
      `),
      bind().query<DocumentRow>(SELECT_DOCUMENTS),
    ]);

    return compact([
      ...inspections.recordset.map((row) => event(row.inspection_open_date, {
        id: `lta:${row.id}:opened`,
        type: 'lta',
        title: 'LTA inspection window opened',
        detail: detailLine(row.status, row.remarks),
        link: LINK,
        meta: metaOf({
          Status: row.status,
          Due: row.inspection_due_date,
          'Days left': row.days_left,
          'Road tax expiry': row.road_tax_expiry,
          Remarks: row.remarks,
        }),
      })),
      ...rowsOf(documents).map((row) => event(row.created_at, {
        id: `lta:doc:${row.id}`,
        type: 'lta',
        title: 'LTA document filed',
        actor: oneLine(row.uploader),
        detail: detailLine(row.doc_type, row.original_name),
        link: LINK,
        meta: metaOf({
          'Document type': row.doc_type,
          File: row.original_name,
          Size: row.size_bytes ? `${Math.ceil(row.size_bytes / 1024)} KB` : null,
        }),
      })),
    ]);
  },

  async stats(ref: VehicleRef): Promise<SourceStats> {
    const pool = await getReadPool();
    const bind = () => pool.request().input('plate', sql.NVarChar(50), ref.vehicleNumber);

    // Two statements, not one: a subquery naming a table that may not exist
    // fails to compile, whereas a guarded statement inside IF is only compiled
    // when the branch runs (the pattern /api/detailing/journey already relies on).
    const [opened, docs] = await Promise.all([
      bind().query<{ total: number; earliest: Date | null }>(`
        SELECT COUNT(inspection_open_date) AS total, MIN(inspection_open_date) AS earliest
        FROM fc_lta_inspections WHERE vehicle_number = @plate
      `),
      bind().query<{ total: number; earliest: Date | null }>(`
        IF OBJECT_ID('fc_lta_inspection_documents', 'U') IS NOT NULL
          SELECT COUNT(*) AS total, MIN(created_at) AS earliest
          FROM fc_lta_inspection_documents
          WHERE lta_inspection_id IN (SELECT id FROM fc_lta_inspections WHERE vehicle_number = @plate)
      `),
    ]);

    const candidates = [toIso(opened.recordset[0]?.earliest), toIso(rowsOf(docs)[0]?.earliest)]
      .filter((v): v is string => v !== null);

    return {
      count: (opened.recordset[0]?.total ?? 0) + (rowsOf(docs)[0]?.total ?? 0),
      earliest: candidates.length > 0 ? candidates.sort()[0] : null,
    };
  },
};
