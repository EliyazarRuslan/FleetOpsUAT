'use client';

import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import SettingsSection from '@/components/settings/SettingsSection';
import { ErrorBanner } from './skeletons';
import { sectionErrorMessage } from './sectionError';
import {
  EMPTY_CCE_FORM,
  useCceUsersMutations,
  useCceUsersQuery,
  type CceForm,
  type CceUserRow,
} from './useCceUsers';
import { CceAddForm, CceEditDialog, CceRemoveDialog, CceUsersBody } from './CceUsersParts';

/** CRUD roster of CCE users (Full Name, CCE, Email, Mobile, Work Phone). */
export default function CceUsersSection() {
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState<CceForm>(EMPTY_CCE_FORM);
  const [editRow, setEditRow] = useState<CceUserRow | null>(null);
  const [editForm, setEditForm] = useState<CceForm>(EMPTY_CCE_FORM);
  const [confirmRemove, setConfirmRemove] = useState<CceUserRow | null>(null);

  const { data, isLoading, isError, error, refetch } = useCceUsersQuery();

  const { createUser, updateUser, removeUser } = useCceUsersMutations({
    onCreated: () => {
      setAddForm(EMPTY_CCE_FORM);
      setShowAdd(false);
    },
    onUpdated: () => setEditRow(null),
    onRemoved: () => setConfirmRemove(null),
  });

  const users = useMemo(() => data?.data ?? [], [data]);
  const errorMsg = sectionErrorMessage({ isError, error, data }, 'Failed to load CCE users');

  const filteredUsers = useMemo(() => {
    const needle = search.trim().toUpperCase();
    if (!needle) return users;
    return users.filter((u) => `${u.fullName} ${u.email ?? ''}`.toUpperCase().includes(needle));
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); memo recomputes when users/search change
  }, [users, search]);

  const startEdit = (row: CceUserRow) => {
    setEditRow(row);
    setEditForm({
      fullName: row.fullName ?? '',
      cce: row.cce ?? '',
      email: row.email ?? '',
      mobile: row.mobile ?? '',
      workPhone: row.workPhone ?? '',
    });
  };

  const handleAdd = (e: React.FormEvent) => {
    // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics (same pattern as the edit form below)
    e.preventDefault();
    if (!addForm.fullName.trim()) return;
    createUser.mutate(addForm);
  };

  return (
    <SettingsSection
      eyebrow="Roster"
      title="CCE"
      description={<>Manage CCE users — the customer care executives referenced across Fleet (CCE owner, assignments, dispatch). Removing a user hides them from pickers; historical records stay intact.</>}
      actions={
        <Button variant="primary" onClick={() => { setShowAdd((v) => !v); setAddForm(EMPTY_CCE_FORM); }}>
          {showAdd ? 'Close' : '+ Add CCE User'}
        </Button>
      }
      toolbar={
        <div className="w-full sm:max-w-xs">
          <Input
            inputSize="sm"
            placeholder="Search by name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search CCE users"
          />
        </div>
      }
    >
      {errorMsg && !isLoading && <ErrorBanner message={errorMsg} onRetry={() => refetch()} />}

      {showAdd && (
        <CceAddForm
          form={addForm}
          onChange={(k, v) => setAddForm((f) => ({ ...f, [k]: v }))}
          onSubmit={handleAdd}
          onCancel={() => { setShowAdd(false); setAddForm(EMPTY_CCE_FORM); }}
          mutation={createUser}
        />
      )}

      <CceUsersBody
        errorMsg={errorMsg}
        showSkeleton={isLoading && !data}
        users={users}
        filteredUsers={filteredUsers}
        onEdit={startEdit}
        onRemove={setConfirmRemove}
      />

      {/* Edit dialog */}
      <CceEditDialog
        row={editRow}
        form={editForm}
        onChange={(k, v) => setEditForm((f) => ({ ...f, [k]: v }))}
        onClose={() => setEditRow(null)}
        mutation={updateUser}
      />

      {/* Remove confirm */}
      <CceRemoveDialog
        target={confirmRemove}
        onClose={() => setConfirmRemove(null)}
        mutation={removeUser}
      />
    </SettingsSection>
  );
}
