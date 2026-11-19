import { sql } from '@/lib/db';
import { CHAUFFEUR_RATE_FIELDS, malaysiaRateKeys, RATE_FIELDS, type MalaysiaRates, type RateSet } from '@/lib/limousineRates';
import { MALAYSIA_DESTINATIONS } from '@/lib/limousineTrip';
import { emptyAccountMasterRateValues, type AccountMasterRateValues } from '@/lib/limousineAccountRates';
import { peakMalaysiaRateKeys, SUBCON_RATE_FIELDS, type SubconRateValues } from '@/lib/limousineSubconRates';

const RATE_SETS: RateSet[] = ['standard', 'peak'];

/** One matrix column: the value key and its DB column (from constants only). */
interface RateColumn { key: string; column: string; kind: 'money' | 'hours' }

/** Where one rate sheet is stored. Master contracts key rows by period, Subcon
 *  Rates by subcon; each lists its own matrix columns. Names come from these constants only. */
export interface RateSheetTables {
  owner: 'period_id' | 'subcon_id';
  standard: string;
  peak: string;
  general: string;
  additional: string;
  fields: readonly RateColumn[];
}

export const MASTER_RATE_TABLES: RateSheetTables = {
  owner: 'period_id',
  standard: 'dbo.fc_limousine_account_master_vehicle_rates',
  peak: 'dbo.fc_limousine_account_master_peak_rates',
  general: 'dbo.fc_limousine_account_master_general_rates',
  additional: 'dbo.fc_limousine_account_master_additional_charges',
  fields: RATE_FIELDS,
};

export const SUBCON_RATE_TABLES: RateSheetTables = {
  owner: 'subcon_id',
  standard: 'dbo.fc_limousine_subcon_vehicle_rates',
  peak: 'dbo.fc_limousine_subcon_peak_rates',
  general: 'dbo.fc_limousine_subcon_general_rates',
  additional: 'dbo.fc_limousine_subcon_additional_charges',
  fields: SUBCON_RATE_FIELDS,
};

type VehicleRateRow = { vehicle_type: string } & Record<string, number | null>;
type SheetRow = { vehicleType: string; values: Record<string, string> };
/** A rate sheet whose matrix rows carry the table set's own columns.
 *  peakMalaysia: Subcon Rates only (PEAK_MY_* general-rate keys). */
type RateSheet = Omit<AccountMasterRateValues, 'standard' | 'peak'> & { standard: SheetRow[]; peak: SheetRow[]; peakMalaysia?: MalaysiaRates };

const moneyText = (value: number | null | undefined) => value === null || value === undefined ? '' : Number(value).toFixed(2);
const hoursText = (value: number | null | undefined) => value === null || value === undefined ? '' : String(Number(value));

export async function readAccountMasterRateValues(request: sql.Request, periodId: string): Promise<AccountMasterRateValues> {
  const { rates } = await readRateSheet(request, periodId, MASTER_RATE_TABLES);
  return rates as AccountMasterRateValues;
}

export async function readSubconRateValues(request: sql.Request, subconId: string): Promise<SubconRateValues> {
  const { rates, generalAmounts } = await readRateSheet(request, subconId, SUBCON_RATE_TABLES);
  const { standard, peak, malaysia } = rates;
  const peakMalaysia = malaysiaFrom(generalAmounts, peakMalaysiaRateKeys);
  return { standard, peak, malaysia, peakMalaysia } as SubconRateValues;
}

function malaysiaFrom(amounts: ReadonlyMap<string, number | null>, keysOf: typeof malaysiaRateKeys): MalaysiaRates {
  return Object.fromEntries(MALAYSIA_DESTINATIONS.map((destination) => {
    const keys = keysOf(destination);
    return [destination, { minHours: hoursText(amounts.get(keys.minHours)), rate: moneyText(amounts.get(keys.rate)) }];
  })) as MalaysiaRates;
}

async function readRateSheet(
  request: sql.Request, periodId: string, tables: RateSheetTables,
): Promise<{ rates: RateSheet; generalAmounts: Map<string, number | null> }> {
  const rates: RateSheet = emptyAccountMasterRateValues();
  const owner = tables.owner;
  for (const set of RATE_SETS) {
    const result = await request.input(`period_${set}`, sql.UniqueIdentifier, periodId).query<VehicleRateRow>(
      `SELECT vehicle_type, ${tables.fields.map((field) => field.column).join(', ')} FROM ${tables[set]} WHERE ${owner} = @period_${set} ORDER BY vehicle_type`,
    );
    rates[set] = result.recordset.map((row) => ({
      vehicleType: row.vehicle_type,
      values: Object.fromEntries(tables.fields.map((field) => [
        field.key,
        field.kind === 'hours' ? hoursText(row[field.column]) : moneyText(row[field.column]),
      ])),
    }));
  }

  const general = await request.input('period_general', sql.UniqueIdentifier, periodId)
    .query<{ rate_key: string; amount: number | null }>(`
      SELECT rate_key, amount FROM ${tables.general} WHERE ${owner} = @period_general
    `);
  const byKey = new Map(general.recordset.map((row) => [row.rate_key, row.amount]));
  rates.chauffeur = Object.fromEntries(CHAUFFEUR_RATE_FIELDS.map((field) => [field.key, moneyText(byKey.get(field.key))])) as typeof rates.chauffeur;
  rates.malaysia = malaysiaFrom(byKey, malaysiaRateKeys);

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
  return { rates, generalAmounts: byKey };
}

async function insertVehicleRates(
  tx: sql.Transaction,
  table: string,
  tables: RateSheetTables,
  periodId: string,
  rows: readonly SheetRow[],
) {
  const { owner, fields } = tables;
  // Every cell blank — saving such a row removes it from the matrix.
  const rowsToSave = rows.filter((row) => fields.some((field) => row.values[field.key]?.trim()));
  const columns = fields.map((field) => field.column);
  for (let offset = 0; offset < rowsToSave.length; offset += 250) {
    const chunk = rowsToSave.slice(offset, offset + 250);
    const request = new sql.Request(tx);
    const values = chunk.map((row, rowIndex) => {
      const prefix = `v${rowIndex}`;
      request.input(`${prefix}_period`, sql.UniqueIdentifier, periodId);
      request.input(`${prefix}_vehicle`, sql.NVarChar(200), row.vehicleType);
      for (const field of fields) {
        const value = row.values[field.key]?.trim();
        request.input(`${prefix}_${field.key}`, field.kind === 'hours' ? sql.Int : sql.Decimal(12, 2), value ? Number(value) : null);
      }
      return `(@${prefix}_period, @${prefix}_vehicle, ${fields.map((field) => `@${prefix}_${field.key}`).join(', ')})`;
    });
    await request.query(`
      INSERT INTO ${table} (${owner}, vehicle_type, ${columns.join(', ')})
      VALUES ${values.join(', ')}
    `);
  }
}

function malaysiaEntries(malaysia: MalaysiaRates, keysOf: typeof malaysiaRateKeys) {
  return MALAYSIA_DESTINATIONS.flatMap((destination) => {
    const keys = keysOf(destination);
    return [
      { key: keys.minHours, value: malaysia[destination].minHours },
      { key: keys.rate, value: malaysia[destination].rate },
    ];
  });
}

async function insertGeneralRates(tx: sql.Transaction, tables: RateSheetTables, periodId: string, rates: RateSheet) {
  const values = [
    ...CHAUFFEUR_RATE_FIELDS.map((field) => ({ key: field.key, value: rates.chauffeur[field.key] })),
    ...malaysiaEntries(rates.malaysia, malaysiaRateKeys),
    ...(rates.peakMalaysia ? malaysiaEntries(rates.peakMalaysia, peakMalaysiaRateKeys) : []),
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

async function insertAdditionalCharges(tx: sql.Transaction, tables: RateSheetTables, periodId: string, rates: RateSheet) {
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

export async function replaceAccountMasterRateValues(tx: sql.Transaction, periodId: string, rates: AccountMasterRateValues) {
  await replaceRateSheet(tx, periodId, rates, MASTER_RATE_TABLES);
}

/** Subcons carry no Chauffeur rates or Additional charges of their own — saved blank
 *  (which also clears any Additional charges stored before they were dropped). */
export async function replaceSubconRateValues(tx: sql.Transaction, subconId: string, rates: SubconRateValues) {
  await replaceRateSheet(tx, subconId, { ...rates, chauffeur: emptyAccountMasterRateValues().chauffeur, additionalCharges: [] }, SUBCON_RATE_TABLES);
}

async function replaceRateSheet(tx: sql.Transaction, periodId: string, rates: RateSheet, tables: RateSheetTables) {
  const owner = tables.owner;
  await new sql.Request(tx).input('owner_id', sql.UniqueIdentifier, periodId).query(`
    DELETE FROM ${tables.standard} WHERE ${owner} = @owner_id;
    DELETE FROM ${tables.peak} WHERE ${owner} = @owner_id;
    DELETE FROM ${tables.general} WHERE ${owner} = @owner_id;
    DELETE FROM ${tables.additional} WHERE ${owner} = @owner_id;
  `);
  await insertVehicleRates(tx, tables.standard, tables, periodId, rates.standard);
  await insertVehicleRates(tx, tables.peak, tables, periodId, rates.peak);
  await insertGeneralRates(tx, tables, periodId, rates);
  await insertAdditionalCharges(tx, tables, periodId, rates);
}
