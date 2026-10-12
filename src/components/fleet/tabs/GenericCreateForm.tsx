'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import type { CreateFieldDef } from './genericFleetTypes';

interface GenericCreateFormProps {
  apiUrl: string;
  queryKey: string;
  fields: CreateFieldDef[];
  title: string;
  onClose: () => void;
}

/** "Create new" modal body for a generic fleet tab — POSTs the form to apiUrl. */
export default function GenericCreateForm({ apiUrl, queryKey, fields, title, onClose }: GenericCreateFormProps) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Record<string, string>>({});

  const create = useMutation({
    mutationFn: async () => {
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Failed');
      }
      const payload = await res.json();
      if (!payload.success) throw new Error(payload.error ?? 'Failed');
      return payload;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: [queryKey] }); onClose(); },
  });

  const missingRequired = fields.some((f) => f.required && !(form[f.key] ?? '').trim());

  return (
    <form
      // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics
      onSubmit={(e) => { e.preventDefault(); if (!missingRequired) create.mutate(); }}
      className="w-full min-w-0 space-y-4 p-4 sm:p-6"
    >
      <h3 className="text-base font-semibold text-charcoal">{title}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f.key} className={f.required ? 'min-w-0 sm:col-span-2' : 'min-w-0'}>
            <label htmlFor={`create-${f.key}`} className="label-th block mb-1">
              {f.label}{f.required && <span className="ml-0.5 text-red-500">*</span>}
            </label>
            <input
              id={`create-${f.key}`}
              aria-label={f.label}
              type={f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text'}
              value={form[f.key] ?? ''}
              onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}
              placeholder={f.placeholder}
              className="h-9 w-full min-w-0 rounded-lg border border-neutral-200 px-3 text-sm focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
            />
          </div>
        ))}
      </div>
      {create.isError && <p className="text-xs text-red-600">{create.error.message}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={create.isPending}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={create.isPending || missingRequired} loading={create.isPending}>
          {create.isPending ? 'Creating…' : 'Create'}
        </Button>
      </div>
    </form>
  );
}
