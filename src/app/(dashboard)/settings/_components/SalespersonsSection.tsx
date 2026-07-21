'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';
import { toast } from '@/components/ui/Toast';
import { ErrorBanner, TableRowSkeleton } from './skeletons';

interface SalespersonRow {
  id: number;
  name: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

interface SalespersonsResponse {
  success: boolean;
  data?: SalespersonRow[];
  error?: string;
}

interface SalespersonMutationResponse {
  success: boolean;
  data?: SalespersonRow;
  error?: string;
  rowsAffected?: number;
}

function useSalespersons() {
  return useQuery<SalespersonsResponse>({
    queryKey: ['salespersons'],
    queryFn: async () => {
      const res = await fetch('/api/salespersons');
      if (!res.ok) throw new Error('Failed to load salespersons');
      return res.json();
    },
  });
}

function formatSalespersonDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

/** Salesperson master with rename cascade into Fleet Listing. Super-admin only. */
// react-doctor-disable-next-line react-doctor/no-giant-component -- list+add+edit+rename flows must share queryClient and salesperson data; splitting would prop-drill
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- independent UI toggles (search/add/edit/delete prompts); each modal is its own concern
export default function SalespersonsSection() {
  const queryClient = useQueryClient();
  // TODO: refactor to useReducer (5 useState — search + add/edit flow could be a single state machine)
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');

  const { data, isLoading, isError, error, refetch } = useSalespersons();

  const createMutation = useMutation<SalespersonMutationResponse, Error, string>({
    mutationFn: async (name: string) => {
      const res = await fetch('/api/salespersons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to create salesperson');
      }
      const payload: SalespersonMutationResponse = await res.json();
      if (!payload.success) {
        throw new Error(payload.error ?? 'Failed to create salesperson');
      }
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['salespersons'] });
      setShowAdd(false);
      setNewName('');
      toast.success('Salesperson created');
    },
    onError: (err) => {
      toast.error(err.message);
    },
  });

  const updateMutation = useMutation<
    SalespersonMutationResponse,
    Error,
    { id: number; payload: { name?: string; active?: boolean } }
  >({
    mutationFn: async ({ id, payload }) => {
      const res = await fetch(`/api/salespersons/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to update salesperson');
      }
      const body: SalespersonMutationResponse = await res.json();
      if (!body.success) {
        throw new Error(body.error ?? 'Failed to update salesperson');
      }
      return body;
    },
    onSuccess: (payload, variables) => {
      queryClient.invalidateQueries({ queryKey: ['salespersons'] });
      if (variables.payload.name !== undefined) {
        const rows = payload.rowsAffected ?? 0;
        if (rows > 0) {
          toast.success(`Salesperson renamed • ${rows} rows updated in Fleet Listing`);
        } else {
          toast.success('Salesperson renamed');
        }
        setEditingId(null);
        setEditName('');
      } else if (variables.payload.active !== undefined) {
        toast.success(variables.payload.active ? 'Salesperson reactivated' : 'Salesperson deactivated');
      }
    },
    onError: (err) => {
      toast.error(err.message);
    },
  });

  const errorMsg = isError
    ? (error instanceof Error ? error.message : 'Failed to load salespersons')
    : data?.error ?? null;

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
        <form onSubmit={handleCreate} className="card p-4">
          <label htmlFor="salesperson-new" className="label-th block mb-1">New salesperson</label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="salesperson-new"
              ref={(el) => { el?.focus(); }}
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value.toUpperCase())}
              placeholder="e.g. JANE TAN"
              maxLength={100}
              className="flex-1 min-w-0 h-9 rounded-lg border border-neutral-200 px-3 text-xs uppercase focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
            />
            <Button
              type="submit"
              variant="primary"
              disabled={createMutation.isPending || newName.trim().length === 0}
              loading={createMutation.isPending}
            >
              {createMutation.isPending ? 'Adding…' : 'Create'}
            </Button>
            <Button
              type="button"
              variant="command"
              onClick={() => { setShowAdd(false); setNewName(''); }}
              disabled={createMutation.isPending}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div aria-busy="true" aria-label="Loading salespersons">
            {Array.from({ length: 6 }).map((_, i) => (
              <TableRowSkeleton key={i} cols={4} />
            ))}
          </div>
        </div>
      ) : filteredRows.length === 0 ? (
        <EmptyState
          title={rowCount === 0 ? 'No salespersons yet' : 'No salespersons match your search'}
          description={rowCount === 0 ? 'Add one above to populate sales attribution.' : 'Try clearing the search.'}
        />
      ) : (
      <div className="card overflow-hidden p-0">
        <div className="rt-scroll">
          <table className="crm-list-table w-full text-xs">
            <thead>
              <tr>
                <th className="px-4 py-3 text-left label-th">Name</th>
                <th className="px-4 py-3 text-left label-th w-28">Status</th>
                <th className="px-4 py-3 text-left label-th w-32">Created</th>
                <th className="px-4 py-3 text-right label-th w-48">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {filteredRows.map((row) => {
                const isEditing = editingId === row.id;
                return (
                  <tr key={row.id} className="hover:bg-neutral-50/50">
                    <td className="px-4 py-2.5 font-semibold text-charcoal uppercase">
                      {isEditing ? (
                        <input
                          ref={(el) => { el?.focus(); }}
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value.toUpperCase())}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') saveEdit(row.id);
                            if (e.key === 'Escape') cancelEdit();
                          }}
                          maxLength={100}
                          aria-label={`Rename ${row.name}`}
                          className="h-8 w-full min-w-0 rounded-md border border-neutral-300 bg-white px-2.5 text-xs uppercase focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
                        />
                      ) : (
                        row.name
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge
                        tone={row.active ? 'success' : 'neutral'}
                        size="sm"
                      >
                        {row.active ? 'Active' : 'Inactive'}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-2.5 text-neutral-500 whitespace-nowrap">
                      {formatSalespersonDate(row.createdAt)}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex justify-end gap-1.5">
                        {isEditing ? (
                          <>
                            <Button
                              size="compact"
                              variant="primary"
                              onClick={() => saveEdit(row.id)}
                              disabled={updateMutation.isPending || editName.trim().length === 0}
                              loading={updateMutation.isPending && updateMutation.variables?.id === row.id}
                            >
                              Save
                            </Button>
                            <Button
                              size="compact"
                              variant="command"
                              onClick={cancelEdit}
                              disabled={updateMutation.isPending}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              size="compact"
                              variant="command"
                              onClick={() => startEdit(row)}
                              disabled={updateMutation.isPending}
                            >
                              Edit
                            </Button>
                            {row.active ? (
                              <Button
                                size="compact"
                                variant="danger"
                                onClick={() =>
                                  updateMutation.mutate({ id: row.id, payload: { active: false } })
                                }
                                disabled={updateMutation.isPending}
                              >
                                Deactivate
                              </Button>
                            ) : (
                              <Button
                                size="compact"
                                variant="command"
                                onClick={() =>
                                  updateMutation.mutate({ id: row.id, payload: { active: true } })
                                }
                                disabled={updateMutation.isPending}
                              >
                                Reactivate
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}
    </SettingsSection>
  );
}
