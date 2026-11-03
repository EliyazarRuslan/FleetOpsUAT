// Vehicle condition storage (spec 2026-10-21 §5). The app never runs this DDL;
// scripts/add-vehicle-condition.ts does. Every condition path no-ops until
// hasVehicleConditionSchema() is true (cached true-only, like the vendor portal guard).
import type { sql } from '@/lib/db';
import {
  CONDITION_ROLES, DIAGRAM_TYPES, DIAGRAM_VIEWS, DAMAGE_TYPES, SEVERITIES,
  MARK_STATUSES, PHOTO_KINDS, ENERGY_KINDS, GPS_STATUSES,
} from '@/lib/vehicleCondition/types';

type Executor = { request: () => sql.Request };

/** IN-list built from the TS vocabulary so DB CHECKs cannot drift from it. */
const inList = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(',');

export const CLEANLINESS_VALUES = ['CLEAN', 'ACCEPTABLE', 'DIRTY'] as const;

export const VEHICLE_CONDITION_DDL: readonly string[] = [
  `IF OBJECT_ID('fc_vehicle_voucher_forms') IS NULL THROW 50000, 'fc_vehicle_voucher_forms missing - run scripts/add-vehicle-voucher-forms-table.ts first', 1;`,
  `IF COL_LENGTH('fc_vehicle_voucher_forms', 'agreement_no') IS NULL ALTER TABLE fc_vehicle_voucher_forms ADD agreement_no NVARCHAR(50) NULL`,
  `IF COL_LENGTH('fc_vehicle_voucher_forms', 'customer_email') IS NULL ALTER TABLE fc_vehicle_voucher_forms ADD customer_email NVARCHAR(255) NULL`,
  `IF COL_LENGTH('fc_vehicle_voucher_forms', 'sent_at') IS NULL ALTER TABLE fc_vehicle_voucher_forms ADD sent_at DATETIME2 NULL`,
  `IF COL_LENGTH('fc_vehicle_voucher_forms', 'sent_to') IS NULL ALTER TABLE fc_vehicle_voucher_forms ADD sent_to NVARCHAR(800) NULL`,
  `IF COL_LENGTH('fc_vehicle_voucher_forms', 'section_locks') IS NULL ALTER TABLE fc_vehicle_voucher_forms ADD section_locks NVARCHAR(MAX) NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_vehicle_conditions')
   CREATE TABLE fc_vehicle_conditions (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     voucher_id INT NOT NULL,
     section_key NVARCHAR(60) NOT NULL,
     role VARCHAR(16) NOT NULL CONSTRAINT CK_vc_role CHECK (role IN (${inList(CONDITION_ROLES)})),
     vehicle_number NVARCHAR(50) NOT NULL,
     chassis_no NVARCHAR(50) NULL,
     agreement_no NVARCHAR(50) NULL,
     job_id NVARCHAR(100) NULL,
     visit_seq INT NULL,
     diagram_type VARCHAR(16) NOT NULL CONSTRAINT CK_vc_diagram_type CHECK (diagram_type IN (${inList(DIAGRAM_TYPES)})),
     odometer_km INT NULL,
     energy VARCHAR(8) NULL CONSTRAINT CK_vc_energy CHECK (energy IS NULL OR energy IN (${inList(ENERGY_KINDS)})),
     fuel_eighths TINYINT NULL CONSTRAINT CK_vc_fuel CHECK (fuel_eighths IS NULL OR fuel_eighths BETWEEN 0 AND 8),
     battery_pct TINYINT NULL CONSTRAINT CK_vc_battery CHECK (battery_pct IS NULL OR battery_pct BETWEEN 0 AND 100),
     cleanliness VARCHAR(16) NULL CONSTRAINT CK_vc_cleanliness CHECK (cleanliness IS NULL OR cleanliness IN (${inList(CLEANLINESS_VALUES)})),
     remarks NVARCHAR(1000) NULL,
     gps_lat DECIMAL(9,6) NULL,
     gps_lng DECIMAL(9,6) NULL,
     gps_accuracy_m INT NULL,
     gps_status VARCHAR(16) NOT NULL CONSTRAINT CK_vc_gps_status CHECK (gps_status IN (${inList(GPS_STATUSES)})),
     inspector_mobile_user_id NVARCHAR(100) NULL,
     inspector_name NVARCHAR(200) NULL,
     captured_at DATETIME2 NOT NULL,
     baseline_condition_id NVARCHAR(100) NULL,
     locked_at DATETIME2 NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_vc_created DEFAULT GETDATE(),
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_vc_updated DEFAULT GETDATE(),
     CONSTRAINT FK_vc_voucher FOREIGN KEY (voucher_id) REFERENCES fc_vehicle_voucher_forms(id),
     CONSTRAINT UX_vc_voucher_section UNIQUE (voucher_id, section_key)
   )`,
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_vehicle_condition_marks')
   CREATE TABLE fc_vehicle_condition_marks (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     condition_id NVARCHAR(100) NOT NULL,
     [view] VARCHAR(16) NOT NULL CONSTRAINT CK_vcm_view CHECK ([view] IN (${inList(DIAGRAM_VIEWS)})),
     x DECIMAL(6,4) NOT NULL CONSTRAINT CK_vcm_x CHECK (x BETWEEN 0 AND 1),
     y DECIMAL(6,4) NOT NULL CONSTRAINT CK_vcm_y CHECK (y BETWEEN 0 AND 1),
     zone NVARCHAR(40) NULL,
     damage_type VARCHAR(16) NOT NULL CONSTRAINT CK_vcm_damage CHECK (damage_type IN (${inList(DAMAGE_TYPES)})),
     severity VARCHAR(8) NOT NULL CONSTRAINT CK_vcm_severity CHECK (severity IN (${inList(SEVERITIES)})),
     note NVARCHAR(300) NOT NULL CONSTRAINT DF_vcm_note DEFAULT '',
     status VARCHAR(16) NOT NULL CONSTRAINT CK_vcm_status CHECK (status IN (${inList(MARK_STATUSES)})),
     baseline_mark_id NVARCHAR(100) NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_vcm_created DEFAULT GETDATE(),
     CONSTRAINT FK_vcm_condition FOREIGN KEY (condition_id) REFERENCES fc_vehicle_conditions(id)
   )`,
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_vehicle_condition_photos')
   CREATE TABLE fc_vehicle_condition_photos (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     condition_id NVARCHAR(100) NOT NULL,
     mark_id NVARCHAR(100) NULL,
     kind VARCHAR(16) NOT NULL CONSTRAINT CK_vcp_kind CHECK (kind IN (${inList(PHOTO_KINDS)})),
     angle NVARCHAR(30) NULL,
     url NVARCHAR(500) NOT NULL,
     original_url NVARCHAR(500) NULL,
     taken_at DATETIME2 NULL,
     gps_lat DECIMAL(9,6) NULL,
     gps_lng DECIMAL(9,6) NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_vcp_created DEFAULT GETDATE(),
     CONSTRAINT FK_vcp_condition FOREIGN KEY (condition_id) REFERENCES fc_vehicle_conditions(id),
     CONSTRAINT FK_vcp_mark FOREIGN KEY (mark_id) REFERENCES fc_vehicle_condition_marks(id) ON DELETE NO ACTION
   )`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_vc_vehicle_role' AND object_id = OBJECT_ID('fc_vehicle_conditions'))
   CREATE INDEX IX_vc_vehicle_role ON fc_vehicle_conditions (vehicle_number, role, locked_at DESC)`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_vc_agreement' AND object_id = OBJECT_ID('fc_vehicle_conditions'))
   CREATE INDEX IX_vc_agreement ON fc_vehicle_conditions (agreement_no)`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_vc_chassis' AND object_id = OBJECT_ID('fc_vehicle_conditions'))
   CREATE INDEX IX_vc_chassis ON fc_vehicle_conditions (chassis_no)`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_vc_captured' AND object_id = OBJECT_ID('fc_vehicle_conditions'))
   CREATE INDEX IX_vc_captured ON fc_vehicle_conditions (captured_at)`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_vcm_condition' AND object_id = OBJECT_ID('fc_vehicle_condition_marks'))
   CREATE INDEX IX_vcm_condition ON fc_vehicle_condition_marks (condition_id)`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_vcp_condition' AND object_id = OBJECT_ID('fc_vehicle_condition_photos'))
   CREATE INDEX IX_vcp_condition ON fc_vehicle_condition_photos (condition_id)`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_vcp_mark' AND object_id = OBJECT_ID('fc_vehicle_condition_photos'))
   CREATE INDEX IX_vcp_mark ON fc_vehicle_condition_photos (mark_id)`,
];

/** The last statement's index: if it exists, the whole script ran (readiness check). */
const LAST_INDEX = { name: 'IX_vcp_mark', table: 'fc_vehicle_condition_photos' } as const;

let schemaReady = false;
let warned = false;

export function resetVehicleConditionSchemaCache(): void {
  schemaReady = false;
  warned = false;
}

export async function hasVehicleConditionSchema(executor: Executor): Promise<boolean> {
  if (schemaReady) return true;
  const r = await executor.request().query<{ ready: number }>(`
    SELECT CASE
      WHEN OBJECT_ID('fc_vehicle_conditions') IS NOT NULL
       AND OBJECT_ID('fc_vehicle_condition_marks') IS NOT NULL
       AND OBJECT_ID('fc_vehicle_condition_photos') IS NOT NULL
       AND COL_LENGTH('fc_vehicle_voucher_forms', 'section_locks') IS NOT NULL
       AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_vc_vehicle_role'
                   AND object_id = OBJECT_ID('fc_vehicle_conditions'))
       AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${LAST_INDEX.name}'
                   AND object_id = OBJECT_ID('${LAST_INDEX.table}'))
      THEN 1 ELSE 0 END AS ready`);
  schemaReady = Number(r.recordset[0]?.ready ?? 0) === 1;
  if (!schemaReady && !warned) {
    warned = true;
    console.error('[vehicle-condition] schema missing — run npx tsx scripts/add-vehicle-condition.ts');
  }
  return schemaReady;
}
