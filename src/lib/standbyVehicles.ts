/**
 * Standby Vehicle groups — the band categories from the ops workbook's
 * "Standby Vehicles" sheet, in its display order. Vehicle-type bands first,
 * customer-dedicated standbys last. Rows without a category group under
 * "Uncategorised" at the bottom of the Standby tab.
 */
export const STANDBY_CATEGORIES = [
  'PC Bus',
  'L200',
  '10 Footer Lorry',
  'Small Vans',
  'Large Vans',
  'Conti',
  'MPV',
  '7 Seater SUV',
  'SUV',
  'Big Sedan',
  'Small Sedan',
  'Apro Standby',
  'BAT Standby',
  'Hilti Standby',
  'Aetos Standby',
] as const;

export const STANDBY_UNCATEGORISED = 'Uncategorised';
