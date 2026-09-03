export interface FleetVehicle {
  id: string;
  [key: string]: unknown;
}

export interface FleetResponse {
  success: boolean;
  data: FleetVehicle[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

export type FleetSaveFn = (id: string, key: string, val: string) => void;
