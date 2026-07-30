// Planner slot constants — shared so the Command Center board guard and the
// Reports slot-utilisation report can't drift apart.

/** Default jobs each timed slot can hold. Untimed lanes (RETURNS / WAITLIST /
 *  BREAKDOWN) are uncapped and deliberately absent.
 *
 *  These are the SEED and the fallback only — Traffic retunes capacity from the
 *  planner (fc_slot_capacity). Read the live values with
 *  getEffectiveSlotLimits() from @/server/detailing/slotCapacity; import this
 *  map directly only where a server-side DB read is impossible. */
export const SLOT_LIMITS: Record<string, number> = { '0930': 9, '1130': 9, '1330': 7 };

/** Display label per lane, in board order. */
export const SLOT_LABELS: Record<string, string> = {
  '0930': '09:30',
  '1130': '11:30',
  '1330': '13:30',
  RETURNS: 'Open Rental / Returns',
  WAITLIST: 'Wait List',
  BREAKDOWN: 'Breakdown',
};

/** Board order for a slot key — unknown lanes sort last. */
export function slotOrder(slot: string): number {
  const order = ['0930', '1130', '1330', 'RETURNS', 'WAITLIST', 'BREAKDOWN'];
  const i = order.indexOf(slot);
  return i === -1 ? order.length : i;
}
