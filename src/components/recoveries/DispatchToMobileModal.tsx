'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';

interface MobileUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  lastLoginAt: string | null;
  webUserId: number | null;
}

interface Props {
  /** Source case id — kept on the prop surface so call sites stay symmetrical with other modals; not read here. */
  caseId: string;
  /** Backend path to POST {mobileUserId} to. */
  dispatchPath: string;
  vehicleNumber: string | null;
  /** Optional subtitle override. Defaults to a generic "Assign this case". */
  title?: string;
  /** Tanstack query keys to invalidate after a successful dispatch. */
  invalidateKeys?: readonly (readonly string[])[];
  onClose: () => void;
}

interface MobileUsersResponse {
  success: boolean;
  data?: MobileUser[];
  error?: string;
}

interface DispatchResponse {
  success: boolean;
  data?: {
    assignedMobileUser: { id: string; email: string; fullName: string };
  };
  error?: string;
}

/**
 * Modal that lists active mobile_users and dispatches a breakdown case to one.
 * The driver discovers the assignment when their app pulls /api/mobile/assignments
 * on next refresh (FCM push not wired yet).
 *
 * Drivers without a matching web User row are visible but disabled — backend
 * /dispatch would reject them with a 409. The UI surfaces this up-front so the
 * dispatcher knows to provision a web account first.
 */
export default function DispatchToMobileModal({
  dispatchPath,
  vehicleNumber,
  title = 'Dispatch to Mobile App',
  invalidateKeys = [['breakdowns']],
  onClose,
}: Props) {
  useLockBodyScroll();
  const [selected, setSelected] = useState<string>('');
  const [mounted, setMounted] = useState(false);
  const queryClient = useQueryClient();
  const overlayRef = useRef<HTMLDivElement>(null);
  // Trap activates on `mounted` — the portal renders null until then. Escape
  // is ignored while a dispatch is in flight.
  useFocusTrap(mounted, overlayRef, {
    onEscape: () => {
      if (!dispatchMutation.isPending) onClose();
    },
  });

  // react-doctor-disable-next-line react-doctor/rendering-hydration-no-flicker -- SSR portal gate: first client render must match the server's null before the portal mounts
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mounted IS read in render via `if (!mounted) return null`; SSR-safe portal gate
    setMounted(true); // react-doctor-disable-line react-doctor/no-initialize-state -- SSR-safe portal gate; a lazy useState initializer would evaluate true on the client but false on the server and mismatch hydration
  }, []);

  const { data, isLoading, error: loadError } = useQuery({
    queryKey: ['mobile-users'],
    queryFn: async () => {
      const res = await fetch('/api/mobile-users');
      if (!res.ok) {
        const err: MobileUsersResponse = await res.json().catch(() => ({ success: false }) as MobileUsersResponse);
        throw new Error(err.error || 'Failed to load');
      }
      const json: MobileUsersResponse = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to load');
      return json.data ?? [];
    },
  });

  const dispatchMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(dispatchPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileUserId: selected }),
      });
      if (!res.ok) {
        const err: DispatchResponse = await res.json().catch(() => ({ success: false }) as DispatchResponse);
        throw new Error(err.error || 'Dispatch failed');
      }
      const json: DispatchResponse = await res.json();
      if (!json.success) throw new Error(json.error || 'Dispatch failed');
      return json.data;
    },
    onSuccess: (result) => {
      const name = result?.assignedMobileUser.fullName ?? 'driver';
      toast.success(`Dispatched to ${name}`);
      invalidateKeys.forEach((key) =>
        queryClient.invalidateQueries({ queryKey: [...key] }),
      );
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Dispatch failed');
    },
  });

  if (!mounted) return null;

  const users = data ?? [];
  const selectedUser = users.find((u) => u.id === selected);
  const canDispatch =
    !!selectedUser && selectedUser.webUserId !== null && !dispatchMutation.isPending;

  const modal = (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-fade-in backdrop-blur-sm"
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- fires toast.success/error (z-[70] portal) on dispatch that a top-layer native <dialog> shown via showModal() would occlude; keeps the z-index custom-overlay stacking per the documented Dialog primitive + AssignReplacementModal rationale
      role="dialog"
      aria-modal="true"
      aria-labelledby="dispatch-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-surface-raised shadow-xl animate-scale-in">
        <div className="border-b border-neutral-100 px-5 py-4">
          <h2 id="dispatch-modal-title" className="text-base font-semibold text-ink">
            {title}
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500">
            {vehicleNumber
              ? `Assign ${vehicleNumber} to a field officer's mobile app.`
              : 'Assign this case to a field officer’s mobile app.'}
          </p>
        </div>

        <div className="px-5 py-4">
          {isLoading ? (
            <p className="py-6 text-center text-sm text-neutral-500">Loading drivers…</p>
          ) : loadError ? (
            <p className="py-6 text-center text-sm text-[var(--status-danger-fg)]">
              {(loadError as Error).message}
            </p>
          ) : users.length === 0 ? (
            <p className="py-6 text-center text-sm text-neutral-500">
              No active mobile users. Seed one with{' '}
              <code className="rounded bg-neutral-100 px-1 py-0.5 text-xs">
                npx tsx scripts/seed-mobile-user.ts
              </code>{' '}
              or have a driver sign in via SSO first.
            </p>
          ) : (
            <ul className="max-h-64 space-y-1 overflow-y-auto">
              {users.map((u) => {
                const disabled = u.webUserId === null;
                return (
                  <li key={u.id}>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => setSelected(u.id)}
                      className={`flex w-full items-start justify-between rounded-lg border px-3 py-2 text-left transition ${
                        selected === u.id
                          ? 'border-primary-accessible bg-primary-50'
                          : disabled
                          ? 'cursor-not-allowed border-neutral-100 bg-neutral-50 opacity-60'
                          : 'border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50'
                      }`}
                      aria-pressed={selected === u.id}
                    >
                      <div>
                        <div className="text-sm font-medium text-ink">{u.fullName}</div>
                        <div className="text-xs text-neutral-500">{u.email}</div>
                        {disabled && (
                          <div className="mt-1 text-xs text-[var(--status-danger-fg)]">
                            No web user — provision before dispatching.
                          </div>
                        )}
                      </div>
                      <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-600">
                        {u.role}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-neutral-100 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={dispatchMutation.isPending}
            className="rounded-lg border border-neutral-200 px-3 py-1.5 text-sm font-medium text-ink hover:bg-neutral-50 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => dispatchMutation.mutate()}
            disabled={!canDispatch}
            className="rounded-lg bg-primary-accessible px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-accessible-hover disabled:opacity-50"
          >
            {dispatchMutation.isPending ? 'Dispatching…' : 'Dispatch'}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
