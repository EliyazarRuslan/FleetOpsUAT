'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';

export interface CreateFieldDef {
  key: string;
  label: string;
  required?: boolean;
  type?: 'text' | 'date' | 'number' | 'select';
  options?: { value: string; label: string }[];
}

interface CreateVehicleModalProps {
  /** Modal heading, e.g. "New Vehicle". */
  title: string;
  /** POST target, e.g. "/api/fleet". */
  endpoint: string;
  fields: CreateFieldDef[];
  open: boolean;
  onClose: () => void;
  /** Called after a successful create (before onClose) — refetch/invalidate here. */
  onCreated: () => void;
}

/** Selects default to their first option; text/date/number start empty. */
function initialFormState(fields: CreateFieldDef[]): Record<string, string> {
  const init: Record<string, string> = {};
  for (const f of fields) {
    if (f.type === 'select' && f.options && f.options.length > 0) {
      init[f.key] = f.options[0].value;
    }
  }
  return init;
}

function CreateVehicleForm({
  title,
  endpoint,
  fields,
  onClose,
  onCreated,
}: Omit<CreateVehicleModalProps, 'open'>) {
  const [form, setForm] = useState<Record<string, string>>(() => initialFormState(fields));

  const create = useMutation({
    mutationFn: async () => {
      // Empty values are omitted so the API's own defaults apply.
      const body: Record<string, string | number> = {};
      for (const f of fields) {
        const raw = (form[f.key] ?? '').trim();
        if (!raw) continue;
        body[f.key] = f.type === 'number' ? Number(raw) : raw;
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload: { success?: boolean; error?: string } | null = await res
        .json()
        .catch(() => null);
      if (!res.ok || !payload?.success) {
        throw new Error(payload?.error ?? `Request failed (HTTP ${res.status})`);
      }
      return payload;
    },
    onSuccess: () => {
      setForm(initialFormState(fields));
      onCreated();
      onClose();
    },
  });

  const setField = (key: string, value: string) => setForm((s) => ({ ...s, [key]: value }));
  const missingRequired = fields.some((f) => f.required && !(form[f.key] ?? '').trim());

  return (
    <form
      // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics
      onSubmit={(e) => {
        e.preventDefault();
        if (!missingRequired && !create.isPending) create.mutate();
      }}
      className="p-6 space-y-4 w-[min(92vw,34rem)]"
    >
      <h3 className="text-base font-semibold text-charcoal">{title}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f.key} className={f.required ? 'sm:col-span-2' : ''}>
            {f.type === 'select' ? (
              <Select
                id={`create-vehicle-${f.key}`}
                label={f.label}
                required={f.required}
                value={form[f.key] ?? ''}
                onChange={(e) => setField(f.key, e.target.value)}
                options={f.options ?? []}
                selectSize="sm"
              />
            ) : (
              <Input
                id={`create-vehicle-${f.key}`}
                label={f.label}
                required={f.required}
                type={f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'}
                value={form[f.key] ?? ''}
                onChange={(e) => setField(f.key, e.target.value)}
                inputSize="sm"
              />
            )}
          </div>
        ))}
      </div>
      {create.isError && (
        <p className="text-xs text-red-600" role="alert">
          {create.error.message}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="command" onClick={onClose} disabled={create.isPending}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          disabled={create.isPending || missingRequired}
          loading={create.isPending}
        >
          {create.isPending ? 'Creating…' : 'Create'}
        </Button>
      </div>
    </form>
  );
}

/**
 * Shared "New Vehicle" create modal for the register pages (Fleet Listing,
 * Replacement Pool, Vehicle Availability). Mirrors GenericFleetTab's
 * CreateForm: local field state, required validation, JSON POST, inline
 * server-error display, busy state, and reset + onCreated() + onClose() on
 * success. The form remounts on every open, so stale drafts/errors never leak.
 */
export default function CreateVehicleModal({
  title,
  endpoint,
  fields,
  open,
  onClose,
  onCreated,
}: CreateVehicleModalProps) {
  return (
    <Dialog isOpen={open} onClose={onClose} variant="modal" ariaLabel={title}>
      {open && (
        <CreateVehicleForm
          title={title}
          endpoint={endpoint}
          fields={fields}
          onClose={onClose}
          onCreated={onCreated}
        />
      )}
    </Dialog>
  );
}
