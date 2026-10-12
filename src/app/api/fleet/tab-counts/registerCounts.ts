/**
 * Row counts behind each Fleet register tab, read in one request so the Fleet
 * page can hide registers that hold no rows yet. Each entry mirrors the GET of
 * the tab's own route: same view permission (`module`) and same row source, so
 * the count always equals the rows the tab would list. SQL is constant text —
 * nothing user-supplied reaches it.
 */
export interface RegisterCountSource {
  /** Module key checked with canViewModule — the same one the tab's GET uses. */
  module: string;
  /** Returns one row with a numeric `n`. */
  sql: string;
}

const countOf = (table: string) => `SELECT COUNT(*) AS n FROM ${table}`;

/** Keyed by Fleet tab id (see FLEET_TABS). */
export const REGISTER_COUNT_SOURCES: Readonly<Record<string, RegisterCountSource>> = {
  'lta-inspection': { module: 'lta', sql: countOf('fc_lta_inspections') },
  // The VEP tab lists the FULL OUTER JOIN of the two legacy VEP tables.
  vep: {
    module: 'vep',
    sql: `SELECT COUNT(*) AS n FROM fc_vep_records s
          FULL OUTER JOIN fc_malaysia_vep m ON m.vehicle_number = s.vehicle_number`,
  },
  obu: { module: 'obu', sql: countOf('fc_obu_records') },
  'car-track': { module: 'car-track', sql: countOf('fc_car_track') },
  avp: { module: 'avp', sql: countOf('fc_avp_records') },
  recalls: { module: 'recalls', sql: countOf('fc_recall_campaigns') },
  'cce-assignment': { module: 'cce-assignment', sql: countOf('fc_cce_assignments') },
  'fmp-servicing': { module: 'fmp', sql: countOf('fc_fmp_records') },
};
