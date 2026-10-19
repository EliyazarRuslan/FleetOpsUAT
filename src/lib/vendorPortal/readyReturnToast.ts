// Toast for the `workshop:ready-return` socket event (spec §8): Traffic learns
// a vehicle can be collected. Pure — the socket hook decides who sees it.
const AUDIENCE: ReadonlySet<string> = new Set(['traffic_controller', 'super_admin']);

export interface ReadyReturnPayload {
  detailingJobId?: string | null;
  vehicleNumber?: string | null;
  vendorName?: string | null;
}

export interface ReadyReturnToast {
  message: string;
  action: { label: string; href: string };
}

const clean = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';

export function readyReturnToast(payload: unknown, roles: readonly string[]): ReadyReturnToast | null {
  if (!roles.some((r) => AUDIENCE.has(r))) return null;
  const p = (payload ?? {}) as ReadyReturnPayload;
  const plate = clean(p.vehicleNumber, 20) || 'A vehicle';
  const vendor = clean(p.vendorName, 120);
  const jobId = clean(p.detailingJobId, 100);
  return {
    message: `${plate} ready for collection${vendor ? ` at ${vendor}` : ''}`,
    action: { label: 'View', href: jobId ? `/command-center?job=${encodeURIComponent(jobId)}` : '/command-center' },
  };
}
