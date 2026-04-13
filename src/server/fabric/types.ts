/** Row shape from Maximo vehicle master via Fabric SQL endpoint */
export interface FabricVehicleRow {
  ASSETNUM: string;
  DESCRIPTION: string | null;
  STATUS: string | null;
  CLASSSTRUCTUREID: string | null;
  SITEID: string | null;
  LOCATION: string | null;
  VENDOR: string | null;
  SERIALNUM: string | null;
  EQ1: string | null;        // Vehicle number (plate)
  EQ2: string | null;        // Engine number
  EQ3: string | null;        // Chassis number
  EQ5: string | null;        // Model
  CHANGEBY: string | null;
  CHANGEDATE: string | null;
}

export interface FabricSyncResult {
  totalFetched: number;
  inserted: number;
  updated: number;
  skipped: number;
  errors: number;
  durationMs: number;
}
