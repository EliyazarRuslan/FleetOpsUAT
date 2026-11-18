import { sql } from '@/lib/db';
import { CHAUFFEUR_RATE_FIELDS, isBlankRate, malaysiaRateKeys, RATE_FIELDS, type RateSet, type RateValues } from '@/lib/limousineRates';
import { MALAYSIA_DESTINATIONS } from '@/lib/limousineTrip';
import { emptyAccountMasterRateValues, type AccountMasterRateRow, type AccountMasterRateValues } from '@/lib/limousineAccountRates';

const RATE_SETS: RateSet[] = ['standard', 'peak'];
const RATE_COLUMNS = RATE_FIELDS.map((field) => field.column);

/** Where one rate sheet is stored. Master contracts key rows by period, Subcon
 *  Rates by subcon; both use the same columns. Names come from these constants only. */
export interface RateSheetTables {
  owner: 'period_id' | 'subcon_id';
  standard: string;
  peak: string;
  general: string;
  additional: string;
}

export const MASTER_RATE_TABLES: RateSheetTables = {
  owner: 'period_id',
  standard: 'dbo.fc_limousine_account_master_vehicle_rates',
  peak: 'dbo.fc_limousine_account_master_peak_rates',
  general: 'dbo.fc_limousine_account_master_general_rates',
  additional: 'dbo.fc_limousine_account_master_additional_charges',
};

export const SUBCON_RATE_TABLES: RateSheetTables = {
  owner: 'subcon_id',
  standard: 'dbo.fc_limousine_subcon_vehicle_rates',
  peak: 'dbo.fc_limousine_subcon_peak_rates',
  general: 'dbo.fc_limousine_subcon_general_rates',
  additional: 'dbo.fc_limousine_subcon_additional_charges',
};

type VehicleRateRow = { vehicle_type: string } & Record<string, number | null>;

const moneyText = (value: number | null | undefined) => value === null || value === undefined ? '' : Number(value).toFixed(2);
const hoursText = (value: number | null | undefined) => value === null || value === undefined ? '' : String(Number(value));

export async function readAccountMasterRateValues(
  request: sql.Request,
  periodId: string,
  tables: RateSheetTables = MASTER_RATE_TABLES,
): Promise<AccountMasterRateValues> {
  const rates = emptyAccountMasterRateValues();
  const owner = tables.owner;
  for (const set of RATE_SETS) {
    const result = await request.input(`period_${set}`, sql.UniqueIdentifier, periodId).query<VehicleRateRow>(
      `SELECT vehicle_type, ${RATE_COLUMNS.join(', ')} FROM ${tables[set]} WHERE ${owner} = @period_${set} ORDER BY vehicle_type`,
    );
    rates[set] = result.recordset.map((row) => ({
      vehicleType: row.vehicle_type,
      values: Object.fromEntries(RATE_FIELDS.map((field) => [
        field.key,
        field.kind === 'hours' ? hoursText(row[field.column]) : moneyText(row[field.column]),
      ])) as RateValues,
    }));
  }

  const general = await request.input('period_general', sql.UniqueIdentifier, periodId)
    .query<{ rate_key: string; amount: number | null }>(`
      SELECT rate_key, amount FROM ${tables.general} WHERE ${owner} = @period_general
    `);
  const byKey = new Map(general.recordset.map((row) => [row.rate_key, row.amount]));
  rates.chauffeur = Object.fromEntries(CHAUFFEUR_RATE_FIELDS.map((field) => [field.key, moneyText(byKey.get(field.key))])) as typeof rates.chauffeur;
  rates.malaysia = Object.fromEntries(MALAYSIA_DESTINATIONS.map((destination) => {
    const keys = malaysiaRateKeys(destination);
    return [destination, { minHours: hoursText(byKey.get(keys.minHours)), rate: moneyText(byKey.get(keys.rate)) }];
  })) as typeof rates.malaysia;

  const additional = await request.input('period_additional', sql.UniqueIdentifier, periodId)
    .query<{ charge_code: string; charge: number; description: string | null }>(`
      SELECT charge_code, charge, description
      FROM ${tables.additional}
      WHERE ${owner} = @period_additional
      ORDER BY charge_code
    `);
  rates.additionalCharges = additional.recordset.map((row) => ({
    code: row.charge_code,
    charge: moneyText(row.charge),
    description: row.description ?? '',
  }));
  return rates;
}

async function insertVehicleRates(
  tx: sql.Transaction,
  table: string,
  owner: RateSheetTables['owner'],
  periodId: string,
  rows: readonly AccountMasterRateRow[],
) {
  const rowsToSave = rows.filter((row) => !isBlankRate(row.values));
  const columns = RATE_FIELDS.map((field) => field.column);
  for (let offset = 0; offset < rowsToSave.length; offset += 250) {
    const chunk = rowsToSave.slice(offset, offset + 250);
    const request = new sql.Request(tx);
    const values = chunk.map((row, rowIndex) => {
      const prefix = `v${rowIndex}`;
      request.input(`${prefix}_period`, sql.UniqueIdentifier, periodId);
      request.input(`${prefix}_vehicle`, sql.NVarChar(200), row.vehicleType);
      for (const field of RATE_FIELDS) {
        const value = row.values[field.key].trim();
        request.input(`${prefix}_${field.key}`, field.kind === 'hours' ? sql.Int : sql.Decimal(12, 2), value ? Number(value) : null);
      }
      return `(@${prefix}_period, @${prefix}_vehicle, ${RATE_FIELDS.map((field) => `@${prefix}_${field.key}`).join(', ')})`;
    });
    await request.query(`
      INSERT INTO ${table} (${owner}, vehicle_type, ${columns.join(', ')})
      VALUES ${values.join(', ')}
    `);
  }
}

async function insertGeneralRates(tx: sql.Transaction, tables: RateSheetTables, periodId: string, rates: AccountMasterRateValues) {
  const values = [
    ...CHAUFFEUR_RATE_FIELDS.map((field) => ({ key: field.key, value: rates.chauffeur[field.key] })),
    ...MALAYSIA_DESTINATIONS.flatMap((destination) => {
      const keys = malaysiaRateKeys(destination);
      return [
        { key: keys.minHours, value: rates.malaysia[destination].minHours },
        { key: keys.rate, value: rates.malaysia[destination].rate },
      ];
    }),
  ].filter((entry) => entry.value.trim());
  if (!values.length) return;
  const request = new sql.Request(tx);
  const rows = values.map((entry, index) => {
    request.input(`period_${index}`, sql.UniqueIdentifier, periodId);
    request.input(`key_${index}`, sql.NVarChar(40), entry.key);
    request.input(`amount_${index}`, sql.Decimal(12, 2), Number(entry.value));
    return `(@period_${index}, @key_${index}, @amount_${index})`;
  });
  await request.query(`
    INSERT INTO ${tables.general} (${tables.owner}, rate_key, amount)
    VALUES ${rows.join(', ')}
  `);
}

async function insertAdditionalCharges(tx: sql.Transaction, tables: RateSheetTables, periodId: string, rates: AccountMasterRateValues) {
  const values = rates.additionalCharges.filter((charge) => charge.charge.trim());
  if (!values.length) return;
  const request = new sql.Request(tx);
  const rows = values.map((charge, index) => {
    request.input(`period_${index}`, sql.UniqueIdentifier, periodId);
    request.input(`code_${index}`, sql.NVarChar(80), charge.code);
    request.input(`charge_${index}`, sql.Decimal(12, 2), Number(charge.charge));
    request.input(`description_${index}`, sql.NVarChar(500), charge.description || null);
    return `(@period_${index}, @code_${index}, @charge_${index}, @description_${index})`;
  });
  await request.query(`
    INSERT INTO ${tables.additional} (${tables.owner}, charge_code, charge, description)
    VALUES ${rows.join(', ')}
  `);
}

export async function replaceAccountMasterRateValues(
  tx: sql.Transaction,
  periodId: string,
  rates: AccountMasterRateValues,
  tables: RateSheetTables = MASTER_RATE_TABLES,
) {
  const owner = tables.owner;
  await new sql.Request(tx).input('owner_id', sql.UniqueIdentifier, periodId).query(`
    DELETE FROM ${tables.standard} WHERE ${owner} = @owner_id;
    DELETE FROM ${tables.peak} WHERE ${owner} = @owner_id;
    DELETE FROM ${tables.general} WHERE ${owner} = @owner_id;
    DELETE FROM ${tables.additional} WHERE ${owner} = @owner_id;
  `);
  await insertVehicleRates(tx, tables.standard, owner, periodId, rates.standard);
  await insertVehicleRates(tx, tables.peak, owner, periodId, rates.peak);
  await insertGeneralRates(tx, tables, periodId, rates);
  await insertAdditionalCharges(tx, tables, periodId, rates);
}
