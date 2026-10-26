// Make → price table (spec 2026-10-26 §2: Japanese/Asian vs Continental).
// Parses free-text `fc_fleet_listing.model` ("MERCEDES-BENZ C180"). Vans and
// lorries always bill on the Asian table ("Japanese/Asian/Van/Lorry" on the
// price list). The CCE can switch the table per assessment; unknown makes
// default to ASIAN and are flagged `recognised: false` so the screen can
// prompt a check.
import type { DiagramType } from '@/lib/vehicleCondition/types';
import type { PriceTable } from './engineTypes';

export interface PriceTableGuess {
  priceTable: PriceTable;
  /** Canonical make, or null when none was recognised. */
  make: string | null;
  recognised: boolean;
}

/** Canonical make → aliases (normalised: upper-case, words separated by single spaces). */
const CONTINENTAL: Readonly<Record<string, readonly string[]>> = {
  'MERCEDES-BENZ': ['MERCEDES BENZ', 'MERCEDES', 'BENZ'],
  BMW: ['BMW'],
  AUDI: ['AUDI'],
  VOLKSWAGEN: ['VOLKSWAGEN', 'VW'],
  VOLVO: ['VOLVO'],
  PORSCHE: ['PORSCHE'],
  PEUGEOT: ['PEUGEOT'],
  RENAULT: ['RENAULT'],
  CITROEN: ['CITROEN'],
  MINI: ['MINI'],
  JAGUAR: ['JAGUAR'],
  'LAND ROVER': ['LAND ROVER', 'RANGE ROVER', 'LANDROVER'],
  OPEL: ['OPEL'],
  SKODA: ['SKODA'],
  SEAT: ['SEAT', 'CUPRA'],
  FIAT: ['FIAT'],
  'ALFA ROMEO': ['ALFA ROMEO', 'ALFA'],
  POLESTAR: ['POLESTAR'],
  SMART: ['SMART'],
  MASERATI: ['MASERATI'],
  BENTLEY: ['BENTLEY'],
  'ROLLS-ROYCE': ['ROLLS ROYCE'],
  FERRARI: ['FERRARI'],
  LAMBORGHINI: ['LAMBORGHINI'],
  IVECO: ['IVECO'],
  SCANIA: ['SCANIA'],
};

const ASIAN: Readonly<Record<string, readonly string[]>> = {
  TOYOTA: ['TOYOTA'], LEXUS: ['LEXUS'], HONDA: ['HONDA'], NISSAN: ['NISSAN'], MAZDA: ['MAZDA'],
  MITSUBISHI: ['MITSUBISHI'], SUBARU: ['SUBARU'], SUZUKI: ['SUZUKI'], DAIHATSU: ['DAIHATSU'],
  ISUZU: ['ISUZU'], HINO: ['HINO'], INFINITI: ['INFINITI'], HYUNDAI: ['HYUNDAI'], KIA: ['KIA'],
  GENESIS: ['GENESIS'], SSANGYONG: ['SSANGYONG', 'KGM'], BYD: ['BYD'], MG: ['MG'], GEELY: ['GEELY'],
  CHERY: ['CHERY'], 'GREAT WALL': ['GREAT WALL', 'GWM', 'HAVAL', 'ORA'], MAXUS: ['MAXUS', 'LDV'],
  FOTON: ['FOTON'], JAC: ['JAC'], DONGFENG: ['DONGFENG'], GAC: ['GAC', 'AION'], XPENG: ['XPENG'],
  NIO: ['NIO'], ZEEKR: ['ZEEKR'], DENZA: ['DENZA'], PROTON: ['PROTON'], PERODUA: ['PERODUA'],
  'KING LONG': ['KING LONG'], YUTONG: ['YUTONG'],
};

interface Alias { alias: string; make: string; table: PriceTable }

const ALIASES: readonly Alias[] = [
  ...Object.entries(CONTINENTAL).flatMap(([make, list]) => list.map((alias) => ({ alias, make, table: 'CONTINENTAL' as const }))),
  ...Object.entries(ASIAN).flatMap(([make, list]) => list.map((alias) => ({ alias, make, table: 'ASIAN' as const }))),
].sort((a, b) => b.alias.length - a.alias.length); // longest first: "MERCEDES BENZ" before "BENZ"

const normalise = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();

const UNKNOWN: PriceTableGuess = { priceTable: 'ASIAN', make: null, recognised: false };

/** Price table for a free-text model; the make appearing earliest in the text wins. */
export function priceTableForModel(modelText: string | null | undefined): PriceTableGuess {
  if (typeof modelText !== 'string') return UNKNOWN;
  const padded = ` ${normalise(modelText)} `;
  if (padded.trim() === '') return UNKNOWN;
  let best: { pos: number; hit: Alias } | null = null;
  for (const hit of ALIASES) {
    const pos = padded.indexOf(` ${hit.alias} `);
    if (pos >= 0 && (best === null || pos < best.pos)) best = { pos, hit };
  }
  return best ? { priceTable: best.hit.table, make: best.hit.make, recognised: true } : UNKNOWN;
}

export interface VehiclePriceTableGuess extends PriceTableGuess {
  /** True when the Asian table was forced because the vehicle is a van or lorry. */
  vanOrLorry: boolean;
}

const VAN_OR_LORRY: ReadonlySet<DiagramType> = new Set(['VAN', 'TRUCK_PICKUP']);

/** Price table for a vehicle: vans and lorries are always ASIAN, everything else follows the make. */
export function priceTableForVehicle(modelText: string | null | undefined, diagramType: DiagramType): VehiclePriceTableGuess {
  const guess = priceTableForModel(modelText);
  if (!VAN_OR_LORRY.has(diagramType)) return { ...guess, vanOrLorry: false };
  return { ...guess, priceTable: 'ASIAN', vanOrLorry: true };
}
