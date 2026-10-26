// Damage billing vocabulary (spec 2026-10-26 §5). Values feed the DB CHECK
// constraints in src/server/damageBilling/schema.ts — change both together
// (the CHECK lists are built from these arrays, so a re-run of
// scripts/add-damage-billing.ts does NOT update an existing constraint).

export const RATE_CATEGORIES = ['BODYWORK', 'STICKER', 'FUEL', 'MILEAGE', 'CLEANING', 'KEYS', 'ACCESSORY', 'OTHER'] as const;
export type RateCategory = (typeof RATE_CATEGORIES)[number];

/** Price table an assessment is billed on (by vehicle brand). */
export const PRICE_TABLES = ['ASIAN', 'CONTINENTAL'] as const;
export type PriceTable = (typeof PRICE_TABLES)[number];

/** A rate applies to one price table, or to both (ANY). */
export const RATE_PRICE_TABLES = [...PRICE_TABLES, 'ANY'] as const;
export type RatePriceTable = (typeof RATE_PRICE_TABLES)[number];

export const RATE_UNITS = ['PANEL', 'WHOLE_CAR', 'EIGHTH', 'PCT', 'KM', 'EACH', 'FLAT', 'BAND'] as const;
export type RateUnit = (typeof RATE_UNITS)[number];

/** DRAFT → (PENDING_MANAGER →) READY → SENT → ACCEPTED | DISPUTED | WAIVED; NO_CHARGE closes at once. */
export const ASSESSMENT_STATUSES = [
  'DRAFT', 'PENDING_MANAGER', 'READY', 'SENT', 'ACCEPTED', 'DISPUTED', 'WAIVED', 'NO_CHARGE',
] as const;
export type AssessmentStatus = (typeof ASSESSMENT_STATUSES)[number];

/** Spec §5 list plus EV_CHARGE (§6 step 5, EV battery drop) and
 *  WARNING_LIGHTS (§6 step 7), which the engine emits. */
export const LINE_KINDS = [
  'SCRATCH', 'DENT', 'PANEL_BEATING', 'WHOLE_CAR', 'STICKER', 'FUEL', 'FUEL_SURCHARGE', 'EV_CHARGE',
  'MILEAGE', 'CLEANING', 'KEYS', 'ACCESSORY', 'WARNING_LIGHTS', 'WORKSHOP_QUOTE', 'MANUAL',
] as const;
export type LineKind = (typeof LINE_KINDS)[number];
