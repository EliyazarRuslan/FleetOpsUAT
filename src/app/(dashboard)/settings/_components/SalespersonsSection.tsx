'use client';

import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import SettingsSection from '@/components/settings/SettingsSection';
import { ErrorBanner } from './skeletons';
import { sectionErrorMessage } from './sectionError';
import { useSalespersonMutations, useSalespersons, type SalespersonRow } from './useSalespersons';
import { SalespersonsBody } from './SalespersonsTable';
import NameDialog from './NameDialog';
import { nameDialogKey, type NameDialogTarget } from './nameDraft';

/** Salesperson master with rename cascade into Fleet Listing. Super-admin only. */
export default function SalespersonsSection() {
  const [search, setSearch] = useState('');
  // One dialog for add and rename.
  const [dialog, setDialog] = useState<NameDialogTarget<SalespersonRow>>(null);
  const close = () => setDialog(null);

  const { data, isLoading, isError, error, refetch } = useSalespersons();
  const { createMutation, updateMutation } = useSalespersonMutations({ onCreated: close, onRenamed: close });

  const errorMsg = sectionErrorMessage({ isError, error, data }, 'Failed to load salespersons');
  const rows = data?.data;

  const filteredRows = useMemo(() => {
    const source = rows ?? [];
    const needle = search.trim().toUpperCase();
    if (!needle) return source;
    return source.filter((r) => r.name.toUpperCase().includes(needle));
  }, [rows, search]);

  const editing = dialog?.mode === 'edit' ? dialog.row : null;
  const saving = editing ? updateMutation.isPending : createMutation.isPending;
  const submitName = (name: string) => {
    if (editing) updateMutation.mutate({ id: editing.id, payload: { name } });
    else createMutation.mutate(name);
  };

  return (
    <SettingsSection
      eyebrow="Roster"
      title="Salespersons"
      description={
        // polish-allow:uppercase Explains how names are stored.
        <>Manage the master list of salespeople who appear in the Fleet Listing &ldquo;Salesperson&rdquo; column. Names are stored in uppercase and renames cascade across Fleet Listing.</>
      }
      actions={
        <Button variant="primary" onClick={() => setDialog({ mode: 'add' })}>
          + New salesperson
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

      <SalespersonsBody
        errorMsg={errorMsg}
        showSkeleton={isLoading && !data}
        rowCount={rows?.length ?? 0}
        filteredRows={filteredRows}
        onEdit={(row) => setDialog({ mode: 'edit', row })}
        updateMutation={updateMutation}
      />

      <NameDialog
        key={nameDialogKey(dialog)}
        open={dialog !== null}
        onClose={close}
        title={editing ? 'Rename salesperson' : 'New salesperson'}
        // polish-allow:uppercase Describes the stored name format.
        description={editing ? 'The new name replaces the old one everywhere in Fleet Listing.' : 'Names are stored in uppercase.'}
        label="Name"
        placeholder="e.g. JANE TAN"
        initial={editing?.name ?? ''}
        // polish-allow:uppercase Enable salesperson name normalisation.
        uppercase
        primaryLabel={editing ? 'Save changes' : 'Create'}
        saving={saving}
        onSubmit={submitName}
      />
    </SettingsSection>
  );
}
