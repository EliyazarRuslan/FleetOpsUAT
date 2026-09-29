import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { todaySg, sgMinutesOfDay } from '@/lib/sgTime';
import { postJson } from './dispatchApi';
import { buildAssignRequest, registerLabel, type AssignRegisterInput } from './assignRegister';

export interface DispatchVehicle {
  vehicleNumber: string;
  vehicleModel?: string;
  customerName?: string;
  cceOwner?: string;
}

export type DispatchUrgency = 'URGENT' | 'NON_URGENT';
export type IncidentType = 'ACCIDENT' | 'BREAKDOWN';

/**
 * Pick detailing time slot based on wall-clock time. Server-side auto-bumps to
 * WAITLIST when slot is full, so client only needs the most-appropriate window.
 */
export function pickUrgentSlot(now: Date = new Date()): string {
  const mins = sgMinutesOfDay(now);
  // Cutoff rules (match server):
  //   0930 assignable until 11:00
  //   1130 assignable until 14:00
  //   1330 assignable until 15:00
  if (mins < 11 * 60) return '0930';
  if (mins < 14 * 60) return '1130';
  if (mins < 15 * 60) return '1330';
  return 'WAITLIST';
}

const slotLabel = (slot: string): string =>
  slot === 'WAITLIST' ? 'Wait List' : `${slot.slice(0, 2)}${slot.slice(2)} slot`;

/**
 * The five Fleet Listing dispatch writes (Non-Recovery, Rental, Recovery,
 * Vehicle Return, Availability / Replacement register) with their toasts and
 * cache invalidations. `onSettledClose` runs after Return / Register succeed
 * so the calling cell can dismiss its modal.
 */
export function useDispatchMutations(vehicle: DispatchVehicle, onSettledClose: () => void) {
  const { vehicleNumber, vehicleModel, customerName, cceOwner } = vehicle;
  const queryClient = useQueryClient();
  const invalidate = (...keys: string[]) => keys.forEach((k) => queryClient.invalidateQueries({ queryKey: [k] }));
  const onError = (err: Error) => toast.error(err.message);

  // Non-recovery → POST /api/detailing
  const detailing = useMutation({
    mutationFn: (urgency: DispatchUrgency) =>
      postJson<{ id: string; effectiveSlot: string; movedToWaitlist: boolean }>('/api/detailing', {
        date: todaySg(),
        timeSlot: urgency === 'URGENT' ? pickUrgentSlot() : 'WAITLIST',
        vehicleNumber,
        vehicleModel: vehicleModel || undefined,
        company: customerName || undefined,
        jobPic: cceOwner || undefined,
        jobScope: urgency === 'URGENT' ? 'Non-Recovery · Urgent' : 'Non-Recovery · Appointment (wait list)',
        status: 'PENDING',
      }, 'Failed to create detailing job'),
    onSuccess: (data, urgency) => {
      invalidate('detailing', 'command-center');
      toast.success(
        urgency === 'URGENT'
          ? (data.movedToWaitlist ? `${vehicleNumber} — slot full, moved to Wait List` : `${vehicleNumber} dispatched to ${slotLabel(data.effectiveSlot)}`)
          : `${vehicleNumber} added to Wait List`,
      );
    },
    onError,
  });

  // Rental → POST /api/detailing with slot=RETURNS (backing slot for Rental UI).
  const rental = useMutation({
    mutationFn: (customer: string) =>
      postJson<{ id: string }>('/api/detailing', {
        date: todaySg(),
        timeSlot: 'RETURNS',
        vehicleNumber,
        vehicleModel: vehicleModel || undefined,
        company: customer.trim() || undefined,
        jobPic: cceOwner || undefined,
        jobScope: 'Rental',
        status: 'PENDING',
      }, 'Failed to create rental job'),
    onSuccess: (_data, customer) => {
      invalidate('detailing', 'command-center');
      toast.success(`${vehicleNumber} → Open Rental for ${customer.trim() || 'customer'} (Command Center)`);
    },
    onError,
  });

  // Recovery → POST /api/breakdowns. Accepts incidentType chosen by CCE.
  const breakdown = useMutation({
    mutationFn: (incidentType: IncidentType) =>
      postJson<unknown>('/api/breakdowns', {
        vehicleNumber,
        summary: `${incidentType === 'ACCIDENT' ? 'Accident' : 'Breakdown'} recovery dispatch · ${customerName ?? 'customer'}`,
        severity: 'HIGH',
        towRequired: true,
        urgency: 'URGENT',
        incidentType,
        customerName: customerName || undefined,
      }, 'Failed to create breakdown'),
    onSuccess: (_data, incidentType) => {
      invalidate('breakdowns', 'breakdowns-open', 'command-center', 'recoveries');
      toast.success(`${vehicleNumber} → ${incidentType === 'ACCIDENT' ? 'accident' : 'breakdown'} dispatched to Recoveries`);
    },
    onError,
  });

  // Vehicle Return → POST /api/fleet/vehicle-return. Sets customer → IDLE.
  const vehicleReturn = useMutation({
    mutationFn: (date: string) =>
      postJson<unknown>('/api/fleet/vehicle-return', { vehicleNumber, returnDate: date }, 'Failed to mark return'),
    onSuccess: () => {
      invalidate('fleet-listing', 'fleet', 'movement-history');
      toast.success(`${vehicleNumber} returned → moved to IDLE`);
      onSettledClose();
    },
    onError,
  });

  // Availability / Replacement → POST to the pool or availability register.
  // Register entry only: the vehicle master status is not touched.
  const register = useMutation({
    mutationFn: async (input: AssignRegisterInput) => {
      const { url, body } = buildAssignRequest({ vehicleNumber, vehicleModel, customerName }, input);
      await postJson<unknown>(url, body, 'Failed to assign vehicle');
      return input.target;
    },
    onSuccess: (target) => {
      invalidate('replacements', 'vehicle-availability', 'pool-categories');
      toast.success(`${vehicleNumber} → ${registerLabel(target)}`);
      onSettledClose();
    },
    onError,
  });

  const pending =
    detailing.isPending || breakdown.isPending || rental.isPending || vehicleReturn.isPending || register.isPending;

  return { detailing, rental, breakdown, vehicleReturn, register, pending };
}
