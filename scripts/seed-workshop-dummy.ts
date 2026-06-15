/**
 * Seed DUMMY workshop jobs + quotations from real vehicle/customer data so the
 * Workshop module can be demoed. All rows are tagged 'DUMMY' in notes for easy
 * cleanup:  DELETE FROM quotation_items WHERE quotation_id IN (SELECT id FROM quotations WHERE notes LIKE 'DUMMY%');
 *           DELETE FROM quotations WHERE notes LIKE 'DUMMY%';
 *           DELETE FROM workshop_jobs WHERE notes LIKE 'DUMMY%';
 *
 * Run: npx tsx scripts/seed-workshop-dummy.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';
import { randomBytes } from 'node:crypto';
import { getPool } from '../src/lib/db';

const JOBS = [
  { vehicleNumber: 'SNJ1320B', workshop: 'Borneo Motors', repairType: 'Accident Repair', status: 'ONGOING', daysAgo: 5, estDays: 4, customer: 'HILTI FAR EAST PTE LTD', items: [['Front bumper replacement', 1, 880], ['Bonnet respray', 1, 450], ['Headlamp assembly (left)', 1, 620]], qStatus: 'APPROVED', nextJob: 'Wheel alignment after panel work' },
  { vehicleNumber: 'SPE4098B', workshop: 'Pitstop Workshop', repairType: 'Servicing', status: 'CHECK_IN', daysAgo: 0, estDays: 2, customer: 'PROSERV PEST PTE. LTD.', items: [['40k km major service', 1, 380], ['Brake pads front set', 1, 260]], qStatus: 'PENDING', nextJob: null },
  { vehicleNumber: 'SLV2283D', workshop: 'Borneo Motors', repairType: 'Breakdown Repair', status: 'PENDING', daysAgo: 2, estDays: 6, customer: 'TRESCAL (SINGAPORE) PTE. LTD.', items: [['Alternator replacement', 1, 950], ['Battery 80Ah AGM', 1, 320], ['Labour - electrical diagnosis', 3, 95]], qStatus: 'PENDING', nextJob: 'Aircon servicing due' },
  { vehicleNumber: 'SMM1837Z', workshop: 'Eurokars Workshop', repairType: 'Accident Repair', status: 'ADDITIONAL_QUOTE', daysAgo: 9, estDays: 3, customer: 'HILTI FAR EAST PTE LTD', items: [['Rear quarter panel repair', 1, 1250], ['Boot lid respray', 1, 480]], qStatus: 'PENDING', nextJob: null },
  { vehicleNumber: 'SMN7055T', workshop: 'Pitstop Workshop', repairType: 'Servicing', status: 'COMPLETED', daysAgo: 12, estDays: -2, customer: 'IDLE', items: [['80k km major service', 1, 420], ['Coolant flush', 1, 90], ['Wiper blades pair', 1, 45]], qStatus: 'APPROVED', nextJob: null },
  { vehicleNumber: 'GBM6377G', workshop: 'EV Specialist Centre', repairType: 'Breakdown Repair', status: 'ONGOING', daysAgo: 4, estDays: 5, customer: 'PROSERV PEST PTE. LTD.', items: [['HV battery module diagnosis', 2, 180], ['Charging port assembly', 1, 740]], qStatus: 'REJECTED', nextJob: 'LTA inspection booking' },
];

const GST = 0.09;

async function main() {
  const pool = await getPool();
  let jobs = 0; let quotes = 0;
  for (const j of JOBS) {
    const veh = await pool.request()
      .input('vn', sql.NVarChar(50), j.vehicleNumber)
      .query('SELECT id FROM vehicles WHERE vehicle_number = @vn');
    const vehicleId = veh.recordset[0]?.id;
    if (!vehicleId) { console.log(`• skip ${j.vehicleNumber} (vehicle not found)`); continue; }

    const dup = await pool.request()
      .input('vid', sql.NVarChar(100), vehicleId)
      .query("SELECT TOP 1 id FROM workshop_jobs WHERE vehicle_id = @vid AND notes LIKE 'DUMMY%'");
    if (dup.recordset[0]) { console.log(`• skip ${j.vehicleNumber} (dummy job exists)`); continue; }

    const jobId = `wsd_${randomBytes(10).toString('hex')}`;
    const checkedIn = new Date(Date.now() - j.daysAgo * 86_400_000);
    const estReady = new Date(Date.now() + j.estDays * 86_400_000);
    const completed = j.status === 'COMPLETED' ? new Date(Date.now() - 86_400_000) : null;

    const subtotalCents = j.items.reduce((s, [, q, p]) => s + Math.round((q as number) * (p as number) * 100), 0);
    const taxCents = Math.round(subtotalCents * GST);
    const totalCents = subtotalCents + taxCents;

    await pool.request()
      .input('id', sql.NVarChar(100), jobId)
      .input('vid', sql.NVarChar(100), vehicleId)
      .input('ws', sql.NVarChar(255), j.workshop)
      .input('wo', sql.NVarChar(100), `WO-DM${String(jobs + 1).padStart(3, '0')}`)
      .input('rt', sql.NVarChar(100), j.repairType)
      .input('st', sql.NVarChar(32), j.status)
      .input('qa', sql.Decimal(12, 2), totalCents / 100)
      .input('qs', sql.NVarChar(32), j.qStatus)
      .input('ci', sql.DateTime2, checkedIn)
      .input('er', sql.DateTime2, estReady)
      .input('co', sql.DateTime2, completed)
      .input('nj', sql.NVarChar(255), j.nextJob)
      .query(`
        INSERT INTO workshop_jobs (id, vehicle_id, workshop_name, work_order_number, repair_type, status,
          quotation_amount, quotation_status, checked_in_at, estimated_ready_at, completed_at,
          next_workshop_job, notes, created_at, updated_at)
        VALUES (@id, @vid, @ws, @wo, @rt, @st, @qa, @qs, @ci, @er, @co, @nj, 'DUMMY demo data', GETDATE(), GETDATE())
      `);
    jobs++;

    const qRef = `Q-DM${String(quotes + 1).padStart(3, '0')}`;
    const qIns = await pool.request()
      .input('ref', sql.VarChar(30), qRef)
      .input('wj', sql.NVarChar(100), jobId)
      .input('vrn', sql.NVarChar(50), j.vehicleNumber)
      .input('cn', sql.NVarChar(255), j.customer)
      .input('sub', sql.Decimal(12, 2), subtotalCents / 100)
      .input('tax', sql.Decimal(12, 2), taxCents / 100)
      .input('tot', sql.Decimal(12, 2), totalCents / 100)
      .input('st', sql.VarChar(20), j.qStatus)
      .input('rr', sql.NVarChar(500), j.qStatus === 'REJECTED' ? 'Amount above customer-approved limit — revise parts pricing' : null)
      .query(`
        INSERT INTO quotations (quotation_ref, workshop_job_id, vehicle_regno, customer_name,
          subtotal, tax_amount, total_amount, status, rejection_reason, notes, created_at, updated_at)
        OUTPUT INSERTED.id
        VALUES (@ref, @wj, @vrn, @cn, @sub, @tax, @tot, @st, @rr, 'DUMMY demo data', GETDATE(), GETDATE())
      `);
    const qid = qIns.recordset[0].id;
    let sort = 0;
    for (const [desc, qty, price] of j.items) {
      await pool.request()
        .input('qid', sql.Int, qid)
        .input('d', sql.NVarChar(500), desc)
        .input('q', sql.Decimal(10, 2), qty)
        .input('p', sql.Decimal(12, 2), price)
        .input('t', sql.Decimal(12, 2), Math.round((qty as number) * (price as number) * 100) / 100)
        .input('s', sql.Int, sort++)
        .query(`
          INSERT INTO quotation_items (quotation_id, item_type, description, quantity, unit_price, total_price, sort_order, created_at)
          VALUES (@qid, 'OTHER', @d, @q, @p, @t, @s, GETDATE())
        `);
    }
    quotes++;
    console.log(`✓ ${j.vehicleNumber} → ${j.workshop} [${j.status}] quote ${qRef} (${j.qStatus})`);
  }
  console.log(`done: ${jobs} jobs, ${quotes} quotations.`);
  process.exit(0);
}

main().catch((e) => { console.error('seed failed:', e); process.exit(1); });
