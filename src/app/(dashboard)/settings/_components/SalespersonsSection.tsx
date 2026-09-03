'use client';

import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import SettingsSection from '@/components/settings/SettingsSection';
import { toast } from '@/components/ui/Toast';
import { ErrorBanner } from './skeletons';
import { sectionErrorMessage } from './sectionError';
import { useSalespersonMutations, useSalespersons, type SalespersonRow } from './useSalespersons';
import { SalespersonAddForm, SalespersonsBody } from './SalespersonsTable';

/** Salesperson master with rename cascade into Fleet Listing. Super-admin only. */
// react-doctor-disable-next-line react-doctor/no-giant-component -- list+add+edit+rename flows must share queryClient and salesperson data; splitting would prop-drill
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- independent UI toggles (search/add/edit/delete prompts); each modal is its own concern
export default function SalespersonsSection() {
  // TODO: refactor to useReducer (5 useState — search + add/edit flow could be a single state machine)
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');

  const { data, isLoading, isError, error, refetch } = useSalespersons();

  const { createMutation, updateMutation } = useSalespersonMutations({
    onCreated: () => {
      setShowAdd(false);
      setNewName('');
    },
    onRenamed: () => {
      setEditingId(null);
      setEditName('');
    },
  });

  const errorMsg = sectionErrorMessage({ isError, error, data }, 'Failed to load salespersons');

  const rows = data?.data;

  const filteredRows = useMemo(() => {
    const source = rows ?? [];
    const needle = search.trim().toUpperCase();
    if (!needle) return source;
    return source.filter((r) => r.name.toUpperCase().includes(needle));
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- deps exhaustive (eslint-verified); memo recomputes when rows/search change
  }, [rows, search]);

  const rowCount = rows?.length ?? 0;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      toast.error('Name cannot be empty');
      return;
    }
    createMutation.mutate(trimmed);
  };

  const startEdit = (row: SalespersonRow) => {
    setEditingId(row.id);
    setEditName(row.name);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditName('');
  };

  const saveEdit = (id: number) => {
    const trimmed = editName.trim();
    if (!trimmed) {
      toast.error('Name cannot be empty');
      return;
    }
    updateMutation.mutate({ id, payload: { name: trimmed } });
  };

  return (
    <SettingsSection
      eyebrow="Roster"
      title="Salespersons"
      description={
        <>Manage the master list of salespeople who appear in the Fleet Listing &ldquo;Salesperson&rdquo; column. Names are stored in uppercase and renames cascade across Fleet Listing.</>
      }
      actions={
        <Button
          variant="primary"
          onClick={() => {
            setShowAdd((v) => !v);
            setNewName('');
          }}
        >
          {showAdd ? 'Close' : '+ New Salesperson'}
        </Button>
      }
      toolbar={
        <div className="w-full sm:max-w-xs">
          <Input
            inputSize="sm"
            placeholder="Search by name"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search salespersons"
          />
        </div>
      }
    >
      {errorMsg && !isLoading && (
        <ErrorBanner message={errorMsg} onRetry={() => refetch()} />
      )}

      {showAdd && (
        <SalespersonAddForm
          name={newName}
          onNameChange={setNewName}
          onSubmit={handleCreate}
          onCancel={() => { setShowAdd(false); setNewName(''); }}
          mutation={createMutation}
        />
      )}

      <SalespersonsBody
        errorMsg={errorMsg}
        showSkeleton={isLoading && !data}
        rowCount={rowCount}
        filteredRows={filteredRows}
        editingId={editingId}
        editName={editName}
        onEditNameChange={setEditName}
        onStartEdit={startEdit}
        onCancelEdit={cancelEdit}
        onSaveEdit={saveEdit}
        updateMutation={updateMutation}
      />
    </SettingsSection>
  );
}
