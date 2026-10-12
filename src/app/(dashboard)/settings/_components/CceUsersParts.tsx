'use client';

import Dialog from '@/components/ui/Dialog';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { TableRowSkeleton } from './skeletons';
import type { CceForm, CceUserRow, CceUsersMutations } from './useCceUsers';

import { staffEmailPlaceholder } from '@/lib/tenant';
/* Presentational pieces of the CCE roster section: field grid, add form,
 * list body (skeleton / empty / table), edit dialog and remove confirm. */

const FIELDS: { key: keyof CceForm; label: string; type?: string; required?: boolean; placeholder?: string }[] = [
  { key: 'fullName', label: 'Full Name', required: true, placeholder: 'e.g. Tan Wei Ming' },
  { key: 'cce', label: 'CCE', placeholder: 'CCE code / name' },
  { key: 'email', label: 'Email', type: 'email', placeholder: staffEmailPlaceholder('name') },
  { key: 'mobile', label: 'Mobile', type: 'tel', placeholder: '+65 9xxx xxxx' },
  { key: 'workPhone', label: 'Work Phone', type: 'tel', placeholder: '+65 6xxx xxxx' },
];

const inputClass = 'h-9 w-full rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20';

type FieldChange = (k: keyof CceForm, v: string) => void;

function FieldGrid({ form, onChange, idPrefix }: { form: CceForm; onChange: FieldChange; idPrefix: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {FIELDS.map((f) => (
        <div key={f.key} className={f.key === 'fullName' ? 'sm:col-span-2' : ''}>
          <label htmlFor={`${idPrefix}-${f.key}`} className="label-th block mb-1">
            {f.label}{f.required && <span className="ml-0.5 text-red-500">*</span>}
          </label>
          <input
            id={`${idPrefix}-${f.key}`}
            aria-label={f.label}
            type={f.type ?? 'text'}
            value={form[f.key]}
            onChange={(e) => onChange(f.key, e.target.value)}
            placeholder={f.placeholder}
            className={inputClass}
          />
        </div>
      ))}
    </div>
  );
}

/** Inline "add CCE user" card. */
export function CceAddForm({
  form,
  onChange,
  onSubmit,
  onCancel,
  mutation,
}: {
  form: CceForm;
  onChange: FieldChange;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
  mutation: CceUsersMutations['createUser'];
}) {
  return (
    <form onSubmit={onSubmit} className="card p-4 space-y-3">
      <FieldGrid form={form} onChange={onChange} idPrefix="cce-add" />
      {mutation.isError && <p className="text-xs text-red-600">{mutation.error.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={mutation.isPending || form.fullName.trim().length === 0} loading={mutation.isPending}>
          {mutation.isPending ? 'Adding…' : 'Create'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={mutation.isPending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Populated roster — mobile card list plus desktop table. */
function CceUsersTable({
  users,
  onEdit,
  onRemove,
}: {
  users: CceUserRow[];
  onEdit: (row: CceUserRow) => void;
  onRemove: (row: CceUserRow) => void;
}) {
  return (
    <div className="card overflow-hidden p-0">
      {/* Mobile list */}
      <ul className="md:hidden divide-y divide-neutral-100">
        {users.map((u) => (
          <li key={u.id} className="px-4 py-3 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-charcoal text-sm">{u.fullName}</span>
              <div className="flex shrink-0 gap-1.5">
                <button type="button" onClick={() => onEdit(u)} className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50">Edit</button>
                <Button variant="danger" size="compact" onClick={() => onRemove(u)}>Remove</Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-neutral-500">
              {u.cce && <span>CCE: {u.cce}</span>}
              {u.email && <span>{u.email}</span>}
              {u.mobile && <span>M: {u.mobile}</span>}
              {u.workPhone && <span>W: {u.workPhone}</span>}
            </div>
          </li>
        ))}
      </ul>

      {/* Desktop table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-neutral-50/80">
              <th className="px-4 py-3 text-left label-th">Full Name</th>
              <th className="px-4 py-3 text-left label-th">CCE</th>
              <th className="px-4 py-3 text-left label-th">Email</th>
              <th className="px-4 py-3 text-left label-th">Mobile</th>
              <th className="px-4 py-3 text-left label-th">Work Phone</th>
              <th className="px-4 py-3 text-right label-th w-32">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-neutral-50/50">
                <td className="px-4 py-2.5 font-semibold text-charcoal">{u.fullName}</td>
                <td className="px-4 py-2.5 text-neutral-600">{u.cce || <span className="text-neutral-300">—</span>}</td>
                <td className="px-4 py-2.5 text-neutral-600">{u.email || <span className="text-neutral-300">—</span>}</td>
                <td className="px-4 py-2.5 text-neutral-600">{u.mobile || <span className="text-neutral-300">—</span>}</td>
                <td className="px-4 py-2.5 text-neutral-600">{u.workPhone || <span className="text-neutral-300">—</span>}</td>
                <td className="px-4 py-2.5 text-right">
                  <div className="inline-flex gap-1.5">
                    <button type="button" onClick={() => onEdit(u)} className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal">Edit</button>
                    <Button variant="danger" size="compact" onClick={() => onRemove(u)}>Remove</Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Section body: nothing while errored, skeleton while first loading,
 *  empty state when the roster is empty, otherwise the table. */
export function CceUsersBody({
  errorMsg,
  showSkeleton,
  users,
  filteredUsers,
  onEdit,
  onRemove,
}: {
  errorMsg: string | null;
  showSkeleton: boolean;
  users: CceUserRow[];
  filteredUsers: CceUserRow[];
  onEdit: (row: CceUserRow) => void;
  onRemove: (row: CceUserRow) => void;
}) {
  if (errorMsg) return null;
  if (showSkeleton) {
    return (
      <div className="card overflow-hidden p-0">
        <div aria-busy="true" aria-label="Loading CCE users">
          {Array.from({ length: 5 }).map((_, i) => <TableRowSkeleton key={i} cols={6} />)}
        </div>
      </div>
    );
  }
  if (users.length === 0) {
    return <EmptyState title="No CCE users yet" description="Add one above to build the CCE roster." />;
  }
  return <CceUsersTable users={filteredUsers} onEdit={onEdit} onRemove={onRemove} />;
}

/** True when the edit form differs from the saved row. */
function cceFormChanged(row: CceUserRow, form: CceForm): boolean {
  return FIELDS.some((f) => form[f.key] !== (row[f.key] ?? ''));
}

/** Edit dialog — closes only when the update isn't in flight; asks before
 *  discarding unsaved edits. */
export function CceEditDialog({
  row,
  form,
  onChange,
  onClose,
  mutation,
}: {
  row: CceUserRow | null;
  form: CceForm;
  onChange: FieldChange;
  onClose: () => void;
  mutation: CceUsersMutations['updateUser'];
}) {
  const formId = 'cce-edit-form';
  return (
    <Modal
      open={row !== null}
      onClose={mutation.isPending ? () => {} : onClose}
      title="Edit CCE user"
      description={row?.fullName}
      dirty={row !== null && !mutation.isPending && cceFormChanged(row, form)}
      footer={
        <ModalFooter
          primaryLabel={mutation.isPending ? 'Saving…' : 'Save'}
          form={formId}
          loading={mutation.isPending}
          disabled={form.fullName.trim().length === 0}
        />
      }
    >
      {row && (
        // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics
        <form
          id={formId}
          onSubmit={(e) => { e.preventDefault(); if (form.fullName.trim()) mutation.mutate({ id: row.id, form }); }}
          className="space-y-4"
        >
          <FieldGrid form={form} onChange={onChange} idPrefix="cce-edit" />
          {mutation.isError && <p role="alert" className="text-xs text-red-600">{mutation.error.message}</p>}
        </form>
      )}
    </Modal>
  );
}

/** Remove confirmation — soft-hides the user from pickers. */
export function CceRemoveDialog({
  target,
  onClose,
  mutation,
}: {
  target: CceUserRow | null;
  onClose: () => void;
  mutation: CceUsersMutations['removeUser'];
}) {
  return (
    <Dialog
      isOpen={target !== null}
      onClose={mutation.isPending ? () => {} : onClose}
      variant="modal"
      ariaLabel="Remove CCE user"
      blockBackdropClose={mutation.isPending}
    >
      {target && (
        <div className="p-6">
          <h3 className="text-base font-semibold text-charcoal">Remove CCE user?</h3>
          <p className="mt-2 text-xs text-neutral-600">
            <span className="font-semibold text-charcoal">{target.fullName}</span> will be hidden from CCE pickers. Existing records referencing this CCE stay untouched.
          </p>
          {mutation.isError && <p className="mt-3 text-xs text-red-600">{mutation.error?.message}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>Cancel</Button>
            <Button variant="destructive" onClick={() => mutation.mutate(target.id)} disabled={mutation.isPending} loading={mutation.isPending}>
              {mutation.isPending ? 'Removing…' : 'Remove'}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
