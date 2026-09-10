/** Additive migration. Run explicitly only after database-owner approval.
 * npx tsx --env-file=.env.local scripts/add-preventive-maintenance.ts --apply
 * Without --apply this prints SQL and never connects.
 */
import { getPool } from '../src/lib/db';
export const maintenanceMigration = `
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.fc_maintenance_plans', 'U') IS NULL
CREATE TABLE dbo.fc_maintenance_plans (
 vehicle_id nvarchar(100) NOT NULL,
 category varchar(16) NOT NULL,
 revision int NOT NULL CONSTRAINT DF_pm_revision DEFAULT 1,
 plan_json nvarchar(max) NOT NULL,
 updated_at datetime2 NOT NULL CONSTRAINT DF_pm_updated DEFAULT SYSDATETIME(),
 CONSTRAINT PK_pm_plans PRIMARY KEY(vehicle_id,category),
 CONSTRAINT FK_pm_vehicle FOREIGN KEY(vehicle_id) REFERENCES dbo.vehicles(id),
 CONSTRAINT CK_pm_category CHECK(category IN ('SERVICING','TYRES','BRAKES','BATTERY')),
 CONSTRAINT CK_pm_json CHECK(ISJSON(plan_json)=1)
);
IF OBJECT_ID('dbo.fc_maintenance_readings', 'U') IS NULL
BEGIN
 CREATE TABLE dbo.fc_maintenance_readings (
  id uniqueidentifier NOT NULL CONSTRAINT PK_pm_readings PRIMARY KEY,
  vehicle_id nvarchar(100) NOT NULL,
  reading_date date NOT NULL,
  km int NOT NULL CONSTRAINT CK_pm_km CHECK(km>=0),
  source nvarchar(80) NOT NULL,
  actor_id int NOT NULL,
  created_at datetime2 NOT NULL CONSTRAINT DF_pm_reading_created DEFAULT SYSDATETIME(),
  CONSTRAINT FK_pm_reading_vehicle FOREIGN KEY(vehicle_id) REFERENCES dbo.vehicles(id)
 );
 CREATE INDEX IX_pm_readings_vehicle_date ON dbo.fc_maintenance_readings(vehicle_id,reading_date) INCLUDE(km,source);
END;
IF OBJECT_ID('dbo.fc_maintenance_history', 'U') IS NULL
BEGIN
 CREATE TABLE dbo.fc_maintenance_history (
  id uniqueidentifier NOT NULL CONSTRAINT PK_pm_history PRIMARY KEY,
  vehicle_id nvarchar(100) NOT NULL,
  category varchar(16) NOT NULL,
  completion_date date NOT NULL,
  km int NOT NULL CONSTRAINT CK_pm_history_km CHECK(km>=0),
  outcome varchar(16) NOT NULL,
  notes nvarchar(2000) NOT NULL,
  actor_id int NOT NULL,
  created_at datetime2 NOT NULL CONSTRAINT DF_pm_history_created DEFAULT SYSDATETIME(),
  CONSTRAINT FK_pm_history_vehicle FOREIGN KEY(vehicle_id) REFERENCES dbo.vehicles(id),
  CONSTRAINT CK_pm_history_category CHECK(category IN ('SERVICING','TYRES','BRAKES','BATTERY')),
  CONSTRAINT CK_pm_outcome CHECK(outcome IN ('SERVICE','INSPECTION','REPLACEMENT'))
 );
 CREATE INDEX IX_pm_history_vehicle ON dbo.fc_maintenance_history(vehicle_id,completion_date);
END;
IF OBJECT_ID('dbo.fc_maintenance_requests', 'U') IS NULL
CREATE TABLE dbo.fc_maintenance_requests (
 request_id uniqueidentifier NOT NULL CONSTRAINT PK_pm_requests PRIMARY KEY,
 vehicle_id nvarchar(100) NOT NULL,
 actor_id int NOT NULL,
 payload_hash char(64) NOT NULL,
 payload_json nvarchar(max) NOT NULL,
 created_at datetime2 NOT NULL CONSTRAINT DF_pm_request_created DEFAULT SYSDATETIME(),
 CONSTRAINT FK_pm_request_vehicle FOREIGN KEY(vehicle_id) REFERENCES dbo.vehicles(id),
 CONSTRAINT CK_pm_request_json CHECK(ISJSON(payload_json)=1)
);
COMMIT;
`;
async function main() {
  if (!process.argv.includes('--apply')) {
    console.log(maintenanceMigration);
    return;
  }
  const pool = await getPool();
  try {
    await pool.request().batch(maintenanceMigration);
    console.log('Preventive maintenance tables ready.');
  } finally {
    await pool.close();
  }
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Migration failed');
  process.exitCode = 1;
});
