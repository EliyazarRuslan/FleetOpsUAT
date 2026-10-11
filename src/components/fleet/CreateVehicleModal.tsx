'use client';

import { useId, useState } from 'react';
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
  /** Hint shown inside the empty control, e.g. an expected format. */
  placeholder?: string;
  /** Format check for a filled-in value: an inline error message, or null when valid. */
  validate?: (value: string) => string | null;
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
  /** Dialog width — use 'lg' for forms with many fields. */
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

/** Inline errors for filled-in fields; empty fields are left to `required`. */
function fieldErrors(fields: CreateFieldDef[], form: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const value = (form[f.key] ?? '').trim();
    const message = value && f.validate ? f.validate(value) : null;
    if (message) errors[f.key] = message;
  }
  return errors;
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

function CreateVehicleDialog({
  title,
  endpoint,
  fields,
  onClose,
  onCreated,
  size,
}: Omit<CreateVehicleModalProps, 'open'>) {
  const formId = useId();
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
      if (!res.ok) {
        const errBody: { error?: string } | null = await res.json().catch(() => null);
        throw new Error(errBody?.error ?? `Request failed (HTTP ${res.status})`);
      }
      const payload: { success?: boolean; error?: string } | null = await res
        .json()
        .catch(() => null);
      if (!payload?.success) {
        throw new Error(payload?.error ?? `Request failed (HTTP ${res.status})`);
      }
      return payload;
    },
    onSuccess: () => {
      onCreated();
      onClose();
    },
  });

  const setField = (key: string, value: string) => setForm((s) => ({ ...s, [key]: value }));
  const missingRequired = fields.some((f) => f.required && !(form[f.key] ?? '').trim());
  const errors = fieldErrors(fields, form);
  const blocked = missingRequired || Object.keys(errors).length > 0;

  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="modal"
      size={size}
      ariaLabel={title}
      header={<h3 className="text-base font-semibold text-charcoal">{title}</h3>}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="command" onClick={onClose} disabled={create.isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={create.isPending || blocked}
            loading={create.isPending}
          >
            {create.isPending ? 'Creating…' : 'Create'}
          </Button>
        </div>
      }
    >
      <form
        id={formId}
        // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics
        onSubmit={(e) => {
          e.preventDefault();
          if (!blocked && !create.isPending) create.mutate();
        }}
        className="space-y-4 p-6"
      >
        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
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
                  placeholder={f.placeholder}
                  error={errors[f.key]}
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
      </form>
    </Dialog>
  );
}

/**
 * Shared create modal for the register pages (Fleet Listing, Replacement
 * Pool, Vehicle Availability, Accidents). Title and action buttons are
 * pinned via the Dialog header/footer chrome so long field lists scroll
 * between them instead of pushing the buttons off-screen; the footer submit
 * button targets the form via the `form` attribute. Mounted only while
 * open, so drafts/errors reset on every reopen.
 */
export default function CreateVehicleModal({
  title,
  endpoint,
  fields,
  open,
  onClose,
  onCreated,
  size = 'md',
}: CreateVehicleModalProps) {
  if (!open) return null;
  return (
    <CreateVehicleDialog
      title={title}
      endpoint={endpoint}
      fields={fields}
      onClose={onClose}
      onCreated={onCreated}
      size={size}
    />
  );
}
