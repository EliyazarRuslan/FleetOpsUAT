import { z } from 'zod';
import { VEHICLE_PLATE_MESSAGE, isValidVehiclePlate, normalizeVehiclePlate } from '@/lib/vehiclePlate';

/**
 * POST /api/accidents body. New cases always start in the Backlog register;
 * section defaults to 'Active Backlog' (the route checks it is a Backlog
 * section). The plate is normalised (upper-case, no spaces/hyphens) and must
 * look like a vehicle plate — free text and markup are rejected.
 */
export const accidentCreateSchema = z.object({
  vehicleNo: z
    .string()
    .trim()
    .min(1, 'Vehicle number is required')
    .max(50)
    .transform(normalizeVehiclePlate)
    .refine(isValidVehiclePlate, VEHICLE_PLATE_MESSAGE),
  mxAccidentNo: z.string().trim().max(50).optional(),
  orderId: z.string().trim().max(100).optional(),
  section: z.string().trim().max(200).default('Active Backlog'),
  dateOfAccident: z.string().trim().max(100).optional(),
  reportingDate: z.string().trim().max(100).optional(),
  cce: z.string().trim().max(100).optional(),
  claimType: z.string().trim().max(20).optional(),
  description: z.string().trim().max(2000).optional(),
  workshop: z.string().trim().max(255).optional(),
  customer: z.string().trim().max(500).optional(),
  vehicleModel: z.string().trim().max(50).optional(),
  estReadyDate: z.string().trim().max(10).optional(),
  dateInWs: z.string().trim().max(10).optional(),
  remarks: z.string().trim().max(1000).optional(),
});
