'use client';

import { useId, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import SubmitHint from '@/components/ui/form/SubmitHint';
import CreateFieldControl from './CreateFieldControl';
import { createPayload, missingCreateFields, type CreateFieldDef } from './createFields';

export type { CreateFieldDef } from './createFields';

interface CreateVehicleModalProps {
  /** Modal title, "Verb noun", e.g. "Add vehicle". */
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

/** Selects default to their first option (unless `noDefault`); text/date/number start empty. */
function initialFormState(fields: CreateFieldDef[]): Record<string, string> {
  const init: Record<string, string> = {};
  for (const f of fields) {
    if (f.type === 'select' && !f.noDefault && f.options && f.options.length > 0) {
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
  // Unsaved input = anything differing from the opening defaults.
  const initialForm = useMemo(() => initialFormState(fields), [fields]);
  const isDirty = fields.some((f) => (form[f.key] ?? '') !== (initialForm[f.key] ?? ''));

  const create = useMutation({
    mutationFn: async () => {
      // Empty values are omitted so the API's own defaults apply.
      const body = createPayload(fields, form);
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
  const missing = missingCreateFields(fields, form);
  const errors = fieldErrors(fields, form);
  const blocked = missing.length > 0 || Object.keys(errors).length > 0;
  const hintId = `${formId}-missing`;

  return (
    <Modal
      open
      onClose={onClose}
      size={size}
      title={title}
      dirty={isDirty && !create.isPending}
      padded={false}
      footer={
        <ModalFooter
          hint={<SubmitHint id={hintId} missing={missing} />}
          primaryLabel={create.isPending ? 'Creating…' : 'Create'}
          form={formId}
          loading={create.isPending}
          disabled={blocked}
          primaryDescribedBy={missing.length ? hintId : undefined}
        />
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
              <CreateFieldControl
                field={f}
                idPrefix="create-vehicle"
                value={form[f.key] ?? ''}
                error={errors[f.key]}
                onChange={(v) => setField(f.key, v)}
              />
            </div>
          ))}
        </div>
        {create.isError && (
          <p className="text-xs text-[var(--status-danger-fg)]" role="alert">
            {create.error.message}
          </p>
        )}
      </form>
    </Modal>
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
