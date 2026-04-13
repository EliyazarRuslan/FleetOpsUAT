/**
 * Import detailing jobs from GBCR Detailing List Apr 2026.xlsx
 *
 * Parses sheets 1-31 (one per day of April) and inserts into jobs table.
 *
 * Usage:
 *   npx tsx scripts/import-jobs.ts
 *   npx tsx scripts/import-jobs.ts --dry-run
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import * as XLSX from 'xlsx';
import sql from 'mssql';
import crypto from 'crypto';

const FILE = '/Users/eliyazar/Downloads/GBCR Detailing List Apr 2026.xlsx';
const DRY_RUN = process.argv.includes('--dry-run');
const YEAR = 2026;
const MONTH = 3; // April (0-indexed)

function cuid(): string {
  return `c${Date.now().toString(36)}${crypto.randomBytes(8).toString('hex')}`;
}

function clean(val: unknown): string | null {
  if (val === undefined || val === null || val === '') return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

function cleanVehicleNumber(raw: unknown): string | null {
  const s = clean(raw);
  if (!s) return null;
  const vn = s.replace(/\s+/g, '').toUpperCase();
  return /^[A-Z]{1,3}\d{1,5}[A-Z]?$/.test(vn) ? vn : null;
}

function parseTime(timeStr: string): { hours: number; minutes: number } | null {
  // Formats: "0930hrs", "09:30", "0930", "10:00 AM"
  const m = timeStr.match(/(\d{1,2})[:\s]?(\d{2})/);
  if (!m) return null;
  const hours = parseInt(m[1]);
  const minutes = parseInt(m[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return { hours, minutes };
}

interface JobRow {
  id: string;
  title: string;
  jobType: string;
  vehicleNumber: string | null;
  replacementVehicle: string | null;
  coordinatorName: string | null;
  customerName: string | null;
  branchCode: string | null;
  scheduledStartAt: Date | null;
  externalReference: string | null;
}

function parseSheet(wb: XLSX.WorkBook, day: number): JobRow[] {
  const ws = wb.Sheets[String(day)];
  if (!ws) return [];

  const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(ws, { defval: '' });
  const jobs: JobRow[] = [];

  for (const row of rows) {
    const vehicleNumber = cleanVehicleNumber(row['__EMPTY_6']);
    if (!vehicleNumber) continue;

    const timeStr = clean(row['GBCR Movement Detail']) ?? '';
    const time = parseTime(timeStr);

    let scheduledStartAt: Date | null = null;
    if (time) {
      scheduledStartAt = new Date(YEAR, MONTH, day, time.hours, time.minutes);
    }

    const jobScope = clean(row['__EMPTY_13']) ?? 'Detailing Job';
    const pic = clean(row['__EMPTY_3']);
    const customer = clean(row['__EMPTY_4']);
    const replacementVn = cleanVehicleNumber(row['__EMPTY_8']);
    const detailId = clean(row['__EMPTY_20']);
    const jobType = clean(row['__EMPTY_11']) ?? 'DETAILING';

    // Map job scope to a job type
    let mappedType = 'DETAILING';
    const scopeLower = jobScope.toLowerCase();
    if (scopeLower.includes('open rental')) mappedType = 'OPEN_RENTAL';
    else if (scopeLower.includes('close rental')) mappedType = 'CLOSE_RENTAL';
    else if (scopeLower.includes('replacement')) mappedType = 'REPLACEMENT';
    else if (scopeLower.includes('workshop') || scopeLower.includes('send in')) mappedType = 'WORKSHOP_SEND';
    else if (scopeLower.includes('collection') || scopeLower.includes('pick up')) mappedType = 'COLLECTION';
    else if (scopeLower.includes('delivery')) mappedType = 'DELIVERY';
    else if (scopeLower.includes('qc') || scopeLower.includes('inspection')) mappedType = 'QC_INSPECTION';

    jobs.push({
      id: cuid(),
      title: `${jobScope} — ${vehicleNumber}`,
      jobType: mappedType,
      vehicleNumber,
      replacementVehicle: replacementVn,
      coordinatorName: pic,
      customerName: customer,
      branchCode: jobType !== 'DETAILING' ? jobType : null,
      scheduledStartAt,
      externalReference: detailId,
    });
  }

  return jobs;
}

async function insertJobs(allJobs: JobRow[]): Promise<void> {
  const config: sql.config = {
    server: process.env.DB_SERVER || '',
    database: process.env.DB_NAME || '',
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD,
    port: parseInt(process.env.DB_PORT || '1433'),
    options: { encrypt: true, trustServerCertificate: true },
    requestTimeout: 60000,
  };

  const pool = await sql.connect(config);
  const now = new Date();

  try {
    // Build vehicle number → id lookup
    const vehicles = await pool.request().query('SELECT id, vehicle_number FROM vehicles');
    const vehicleMap = new Map(
      vehicles.recordset.map((r: { id: string; vehicle_number: string }) => [r.vehicle_number, r.id]),
    );

    let success = 0;
    const skipped = 0;
    let failed = 0;

    for (const job of allJobs) {
      try {
        const sourceVehicleId = job.vehicleNumber ? vehicleMap.get(job.vehicleNumber) ?? null : null;
        const replacementVehicleId = job.replacementVehicle ? vehicleMap.get(job.replacementVehicle) ?? null : null;

        await pool.request()
          .input('id', sql.NVarChar(100), job.id)
          .input('ext', sql.NVarChar(100), job.externalReference)
          .input('type', sql.NVarChar(50), job.jobType)
          .input('status', sql.NVarChar(32), 'PENDING')
          .input('priority', sql.NVarChar(32), 'NORMAL')
          .input('title', sql.NVarChar(255), job.title.slice(0, 255))
          .input('start', sql.DateTime2, job.scheduledStartAt)
          .input('branch', sql.NVarChar(50), job.branchCode)
          .input('coord', sql.NVarChar(255), job.coordinatorName)
          .input('srcVeh', sql.NVarChar(100), sourceVehicleId)
          .input('rplVeh', sql.NVarChar(100), replacementVehicleId)
          .input('now', sql.DateTime2, now)
          .query(`INSERT INTO jobs (id, external_reference, job_type, status, priority, title,
                    scheduled_start_at, branch_code, coordinator_name,
                    source_vehicle_id, replacement_vehicle_id, created_at, updated_at)
                  VALUES (@id, @ext, @type, @status, @priority, @title,
                    @start, @branch, @coord, @srcVeh, @rplVeh, @now, @now)`);
        success++;
      } catch (err) {
        failed++;
        if (failed <= 3) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`  Error: ${msg}`);
        }
      }
    }

    console.log(`\nJobs import complete:`);
    console.log(`  Success: ${success}`);
    console.log(`  Skipped: ${skipped}`);
    console.log(`  Failed:  ${failed}`);
  } finally {
    await pool.close();
  }
}

async function main() {
  console.log('=== FleetOps Jobs Import (April 2026) ===\n');

  const wb = XLSX.readFile(FILE);
  const allJobs: JobRow[] = [];

  for (let day = 1; day <= 30; day++) {
    const jobs = parseSheet(wb, day);
    if (jobs.length > 0) {
      console.log(`  Day ${day}: ${jobs.length} jobs`);
      allJobs.push(...jobs);
    }
  }

  console.log(`\nTotal jobs parsed: ${allJobs.length}`);

  // Stats
  const withTime = allJobs.filter(j => j.scheduledStartAt).length;
  const withReplacement = allJobs.filter(j => j.replacementVehicle).length;
  const byType = new Map<string, number>();
  for (const j of allJobs) byType.set(j.jobType, (byType.get(j.jobType) ?? 0) + 1);
  console.log(`  With scheduled time: ${withTime}`);
  console.log(`  With replacement:    ${withReplacement}`);
  console.log(`  By type:`, Object.fromEntries(byType));

  if (DRY_RUN) {
    console.log('\n--dry-run: No database writes.');
    const sample = allJobs.slice(0, 3);
    for (const j of sample) {
      console.log(`  ${j.scheduledStartAt?.toISOString().slice(0,16) ?? 'TBD'} | ${j.jobType} | ${j.vehicleNumber} | ${j.coordinatorName ?? '-'}`);
    }
    return;
  }

  await insertJobs(allJobs);
}

main().catch(err => {
  console.error('Import failed:', err);
  process.exit(1);
});
