'use client';

import ConfirmDialog from '@/components/ui/ConfirmDialog';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { TableRowSkeleton } from './skeletons';
import type { CceForm, CceUserRow, CceUsersMutations } from './useCceUsers';

import { staffEmailPlaceholder } from '@/lib/tenant';
/* Presentational pieces of the CCE roster section: field grid, add form,
 * list body (skeleton / empty / table), edit dialog and remove confirm. */

const FIELDS: { key: keyof CceForm; label: string; type?: string; required?: boolean; placeholder?: string }[] = [
  { key: 'fullName', label: 'Full name', required: true, placeholder: 'e.g. Tan Wei Ming' },
  { key: 'cce', label: 'CCE', placeholder: 'CCE code / name' },
  { key: 'email', label: 'Email', type: 'email', placeholder: staffEmailPlaceholder('name') },
  { key: 'mobile', label: 'Mobile', type: 'tel', placeholder: '+65 9xxx xxxx' },
  { key: 'workPhone', label: 'Work phone', type: 'tel', placeholder: '+65 6xxx xxxx' },
];

const inputClass = 'h-9 w-full rounded-md border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20';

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
                <Button variant="ghost" size="compact" onClick={() => onEdit(u)} aria-label={`Edit ${u.fullName}`}>Edit</Button>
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
              <th className="px-4 py-3 text-left label-th">Full name</th>
              <th className="px-4 py-3 text-left label-th">CCE</th>
              <th className="px-4 py-3 text-left label-th">Email</th>
              <th className="px-4 py-3 text-left label-th">Mobile</th>
              <th className="px-4 py-3 text-left label-th">Work phone</th>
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
                    <Button variant="ghost" size="compact" onClick={() => onEdit(u)} aria-label={`Edit ${u.fullName}`}>Edit</Button>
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
    return <EmptyState title="No CCE users yet" description="Use “Add CCE user” to build the CCE roster." />;
  }
  return <CceUsersTable users={filteredUsers} onEdit={onEdit} onRemove={onRemove} />;
}

/** True when the form differs from the saved row (or from blank, when adding). */
function cceFormChanged(row: CceUserRow | null, form: CceForm): boolean {
  return FIELDS.some((f) => form[f.key] !== ((row?.[f.key] as string | null | undefined) ?? ''));
}

/** The one add / edit CCE dialog. `row === null` adds; closing asks before
 *  discarding unsaved input and is blocked while the save is in flight. */
export function CceFormDialog({
  open,
  row,
  form,
  onChange,
  onClose,
  onSubmit,
  pending,
  error,
}: {
  open: boolean;
  row: CceUserRow | null;
  form: CceForm;
  onChange: FieldChange;
  onClose: () => void;
  onSubmit: () => void;
  pending: boolean;
  error: string | null;
}) {
  const formId = 'cce-user-form';
  const adding = row === null;
  const missing = form.fullName.trim() ? [] : ['Full name'];
  return (
    <Modal
      open={open}
      onClose={pending ? () => {} : onClose}
      title={adding ? 'Add CCE user' : `Edit CCE user · ${row.fullName}`}
      description={adding ? 'Shows up in every CCE picker once saved.' : row.email ?? undefined}
      dirty={!pending && cceFormChanged(row, form)}
      footer={
        <ModalFooter
          primaryLabel={adding ? 'Add CCE user' : 'Save changes'}
          form={formId}
          loading={pending}
          disabled={missing.length > 0}
          primaryDescribedBy="cce-form-hint"
          hint={<SubmitHint id="cce-form-hint" missing={missing} />}
        />
      }
    >
      {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics */}
      <form
        id={formId}
        onSubmit={(e) => { e.preventDefault(); if (missing.length === 0) onSubmit(); }}
        className="space-y-4"
      >
        <FieldGrid form={form} onChange={onChange} idPrefix={adding ? 'cce-add' : 'cce-edit'} />
        {error && <ErrorInlineAlert message={error} />}
      </form>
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
    <ConfirmDialog
      open={target !== null}
      onClose={mutation.isPending ? () => {} : onClose}
      onConfirm={() => target && mutation.mutate(target.id)}
      variant="danger"
      title={`Remove CCE user · ${target?.fullName ?? ''}`}
      description="They will be hidden from CCE pickers. Existing records referencing this CCE stay untouched."
      confirmLabel="Remove"
      loading={mutation.isPending}
    >
      {mutation.isError && <ErrorInlineAlert message={mutation.error?.message ?? 'Failed to remove'} />}
    </ConfirmDialog>
  );
}
