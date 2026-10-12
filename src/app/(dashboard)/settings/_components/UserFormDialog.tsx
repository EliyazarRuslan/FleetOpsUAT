'use client';

import { useState } from 'react';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Select from '@/components/ui/Select';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import FormField from '@/components/ui/form/FormField';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { useMissingFields } from '@/components/ui/form/missingFields';
import { type UserRow } from '../_lib/types';
import { initialRoles } from '../_lib/roleDefaults';
import RolePicker from './RolePicker';

export interface UserFormPayload {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  roles: string[];
  /** Edit only. */
  status?: 'active' | 'inactive';
  /** Add only. */
  password?: string;
}

interface UserFormDialogProps {
  /** `null` = add a new user; a row = edit that user. */
  target: UserRow | null;
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: UserFormPayload) => void;
  isPending: boolean;
  error?: string | null;
  /** Disable the status control when editing yourself. */
  selfEdit?: boolean;
}

const FORM_ID = 'settings-user-form';

interface Draft {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  roles: string[];
  status: 'active' | 'inactive';
  password: string;
}

function draftFor(target: UserRow | null): Draft {
  return {
    firstName: target?.first_name ?? '',
    lastName: target?.last_name ?? '',
    email: target?.email ?? '',
    phone: target?.phone ?? '',
    roles: initialRoles(target?.roles),
    status: !target || target.status === 'active' ? 'active' : 'inactive',
    password: '',
  };
}

function isDirty(a: Draft, b: Draft): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}

/**
 * The one add / edit user dialog. The parent remounts it per target
 * (`key`), so fields seed from props without an effect.
 */
export default function UserFormDialog({ target, open, onClose, onSubmit, isPending, error, selfEdit }: UserFormDialogProps) {
  const adding = target === null;
  const [initial] = useState(() => draftFor(target));
  const [draft, setDraft] = useState(initial);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const missing = useMissingFields([
    { label: 'First name', value: draft.firstName },
    { label: 'Email', value: draft.email },
    { label: 'Password (8+ characters)', ok: draft.password.length >= 8, when: adding },
    { label: 'Role', ok: draft.roles.length > 0 },
  ]);

  const submit = () => {
    if (missing.length > 0 || isPending) return;
    onSubmit({
      firstName: draft.firstName.trim(),
      lastName: draft.lastName.trim(),
      email: draft.email.trim(),
      phone: draft.phone.trim(),
      roles: draft.roles,
      ...(adding ? { password: draft.password } : { status: draft.status }),
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title={adding ? 'Add user' : `Edit user · ${target.full_name || target.email}`}
      description={adding ? 'They sign in with this email and password.' : target.email}
      dirty={isDirty(initial, draft)}
      footer={
        <ModalFooter
          primaryLabel={adding ? 'Create user' : 'Save changes'}
          form={FORM_ID}
          loading={isPending}
          disabled={missing.length > 0}
          primaryDescribedBy="user-form-hint"
          hint={<SubmitHint id="user-form-hint" missing={missing} />}
        />
      }
    >
      {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form, TanStack mutation, no SSR submit */}
      <form id={FORM_ID} onSubmit={(e) => { e.preventDefault(); submit(); }} className="grid gap-3 sm:grid-cols-2">
        <Input id="user-first" label="First name" required value={draft.firstName} onChange={(e) => set('firstName', e.target.value)} />
        <Input id="user-last" label="Last name" value={draft.lastName} onChange={(e) => set('lastName', e.target.value)} />
        <Input id="user-email" type="email" label="Email" required className="sm:col-span-2" value={draft.email} onChange={(e) => set('email', e.target.value)} />
        <Input id="user-phone" type="tel" label="Contact no." value={draft.phone} onChange={(e) => set('phone', e.target.value)} />
        {adding ? (
          <Input
            id="user-password"
            type="password"
            label="Password"
            required
            minLength={8}
            autoComplete="new-password"
            hint="Minimum 8 characters."
            value={draft.password}
            onChange={(e) => set('password', e.target.value)}
          />
        ) : (
          <Select
            id="user-status"
            label="Status"
            options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]}
            value={draft.status}
            onChange={(e) => set('status', e.target.value as Draft['status'])}
            disabled={selfEdit}
          />
        )}
        <FormField label="Roles" required className="sm:col-span-2" hint={selfEdit ? 'You cannot change your own status.' : 'Pick at least one role. Hidden roles are not offered.'}>
          <RolePicker value={draft.roles} onChange={(roles) => set('roles', roles)} disabled={isPending} />
        </FormField>
        {error && <ErrorInlineAlert className="sm:col-span-2" message={error} />}
      </form>
    </Modal>
  );
}
