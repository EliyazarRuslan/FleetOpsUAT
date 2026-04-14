'use client';

import { useQuery } from '@tanstack/react-query';
import StatusDropdown from './StatusDropdown';
import DaysOutBadge from './DaysOutBadge';
import InlineEditCell from '@/components/ui/InlineEditCell';
import Dialog from '@/components/ui/Dialog';
import PhotoUpload from '@/components/ui/PhotoUpload';
import { useOverrideUpdate } from '@/hooks/useFleetMutation';

interface VehicleDetailDrawerProps {
  vehicleId: string | null;
  onClose: () => void;
}

export default function VehicleDetailDrawer({ vehicleId, onClose }: VehicleDetailDrawerProps) {
  const overrideMutation = useOverrideUpdate();

  const { data, isLoading } = useQuery({
    queryKey: ['vehicle-detail', vehicleId],
    queryFn: async () => {
      const res = await fetch(`/api/fleet/${vehicleId}`);
      if (!res.ok) throw new Error('Failed to fetch');
      return res.json();
    },
    enabled: !!vehicleId,
  });

  if (!vehicleId) return null;

  const vehicle = data?.data;

  return (
    <Dialog isOpen onClose={onClose} variant="drawer-right" ariaLabel="Vehicle detail">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-100 px-6 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-neutral-400">Vehicle Detail</p>
            {vehicle && (
              <h2 className="mt-1 text-xl font-semibold text-charcoal">{vehicle.vehicleNumber}</h2>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-charcoal"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {isLoading ? (
          <div className="flex flex-1 items-center justify-center">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
          </div>
        ) : !vehicle ? (
          <div className="flex flex-1 items-center justify-center text-sm text-neutral-400">Vehicle not found</div>
        ) : (
          <div className="flex-1 space-y-5 p-6">
            {/* Vehicle Info */}
            <div className="rounded-2xl bg-neutral-50 p-4">
              <p className="text-sm font-medium text-charcoal">{vehicle.model}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {vehicle.vehicleType && (
                  <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                    {vehicle.vehicleType}
                  </span>
                )}
                {vehicle.vehicleClass && (
                  <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[11px] font-medium text-neutral-600">
                    {vehicle.vehicleClass}
                  </span>
                )}
              </div>
            </div>

            {/* Status */}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-400">Current Status</p>
              <div className="mt-2 flex items-center gap-3">
                <StatusDropdown
                  vehicleId={vehicle.id}
                  currentStatus={vehicle.currentStatus?.code ?? null}
                  allowedTransitions={vehicle.allowedTransitions}
                />
                <DaysOutBadge daysOut={vehicle.daysOut} />
              </div>
              {vehicle.currentStatus?.workshopName && (
                <p className="mt-1 text-xs text-neutral-500">Workshop: {vehicle.currentStatus.workshopName}</p>
              )}
              {vehicle.currentStatus?.notes && (
                <p className="mt-1 text-xs text-neutral-500">{vehicle.currentStatus.notes}</p>
              )}
            </div>

            {/* Editable Fields */}
            <div className="space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-400">Details</p>

              <div className="grid grid-cols-1 sm:grid-cols-[100px_1fr] sm:items-center gap-y-2 text-sm">
                <span className="text-neutral-400">CCE Owner</span>
                <InlineEditCell
                  mode="text"
                  value={vehicle.override?.cceOwner ?? vehicle.cceOwner ?? ''}
                  placeholder="Assign CCE..."
                  onSave={(val) => overrideMutation.mutate({ vehicleId: vehicle.id, payload: { cceOwner: val } })}
                  isLoading={overrideMutation.isPending}
                />

                <span className="text-neutral-400">Location</span>
                <InlineEditCell
                  mode="text"
                  value={vehicle.override?.location ?? vehicle.location ?? ''}
                  placeholder="Set location..."
                  onSave={(val) => overrideMutation.mutate({ vehicleId: vehicle.id, payload: { location: val } })}
                  isLoading={overrideMutation.isPending}
                />

                <span className="text-neutral-400">Workshop</span>
                <InlineEditCell
                  mode="text"
                  value={vehicle.override?.workshopPreference ?? vehicle.workshopPreference ?? ''}
                  placeholder="Preferred workshop..."
                  onSave={(val) => overrideMutation.mutate({ vehicleId: vehicle.id, payload: { workshopPreference: val } })}
                  isLoading={overrideMutation.isPending}
                />

                <span className="text-neutral-400">Notes</span>
                <InlineEditCell
                  mode="text"
                  value={vehicle.override?.notes ?? ''}
                  placeholder="Add notes..."
                  onSave={(val) => overrideMutation.mutate({ vehicleId: vehicle.id, payload: { notes: val } })}
                  isLoading={overrideMutation.isPending}
                />
              </div>
            </div>

            {/* Active Breakdowns */}
            {vehicle.breakdownCases?.length > 0 && (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-red-500">Open Breakdowns</p>
                {vehicle.breakdownCases.map((b: { id: string; summary: string; severity: string; reportedAt: string }) => (
                  <div key={b.id} className="mt-2 rounded-xl border border-red-100 bg-red-50 p-3">
                    <p className="text-sm font-medium text-red-700">{b.summary}</p>
                    <p className="mt-1 text-xs text-red-500">
                      {b.severity} — reported {new Date(b.reportedAt).toLocaleDateString('en-SG')}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Photo Upload */}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-400">Photos</p>
              <div className="mt-2">
                <PhotoUpload
                  vehicleId={vehicle.id}
                  category="vehicle"
                  invalidateKeys={[['vehicle-detail', vehicle.id]]}
                />
              </div>
            </div>

            {/* Event Timeline */}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-400">Activity Log</p>
              <div className="mt-2 space-y-2">
                {(vehicle.vehicleEvents ?? []).slice(0, 10).map((e: { id: string; eventSummary: string; occurredAt: string; actorUser?: { fullName: string } }) => (
                  <div key={e.id} className="flex items-start gap-2 text-xs">
                    <div className="mt-1.5 h-1.5 w-1.5 rounded-full bg-neutral-300" />
                    <div>
                      <p className="text-neutral-600">{e.eventSummary}</p>
                      <p className="text-neutral-400">
                        {new Date(e.occurredAt).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                        {e.actorUser && ` — ${e.actorUser.fullName}`}
                      </p>
                    </div>
                  </div>
                ))}
                {(!vehicle.vehicleEvents || vehicle.vehicleEvents.length === 0) && (
                  <p className="text-xs text-neutral-400">No activity yet</p>
                )}
              </div>
            </div>
          </div>
        )}
    </Dialog>
  );
}
