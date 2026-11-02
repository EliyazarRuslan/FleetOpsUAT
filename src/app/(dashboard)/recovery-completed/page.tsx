'use client';

import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import ScopeProgress from '@/components/command-center/ScopeProgress';
import AttachmentGrid from '@/components/command-center/AttachmentGrid';
import JobJourneyTimeline from '@/app/(dashboard)/command-center/_components/JobJourneyTimeline';
import ClaimAllowanceCard from '@/app/(dashboard)/command-center/_components/ClaimAllowanceCard';
import {
  photoCaptionMap,
  withChecklistCaptions,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import type { ChecklistPhotos } from '@/lib/detailingChecklist';
import { toast } from '@/components/ui/Toast';
import { activateOnKey } from '@/lib/a11y';

interface CompletedRecovery {
  id: string;
  detail_id: string | null;
  vehicle_number: string | null;
  vehicle_model: string | null;
  company: string | null;
  username: string | null;
  contact_number: string | null;
  address: string | null;
  job_pic: string | null;
  completed_by: string | null;
  attended_by: string | null;
  job_scope: string | null;
  send_to_workshop: string | null;
  remarks: string | null;
  action_taken: string | null;
  replacement_vehicle: string | null;
  replacement_vehicle_model: string | null;
  workshop_scopes: string | null;
  job_time: string | null;
  ret_by: string | null;
  back_to_back: string | null;
  rpl_veh_location: string | null;
  user_email: string | null;
  veh_repl_remarks: string | null;
  /** Parsed server-side from the photo_urls JSON column. */
  photo_urls: string[];
  /** Parsed server-side from the checklist_photos JSON column. */
  checklist_photos: ChecklistPhotos;
  job_date: string | null;
  completed_at: string | null;
  case_summary: string | null;
  case_location: string | null;
  recovery_status: string | null;
}

interface ApiResponse {
  success: boolean;
  data?: CompletedRecovery[];
  meta?: { total: number; page: number; limit: number; totalPages: number };
  error?: string;
}

const COLUMNS = 7;

function fmtCompleted(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore',
  });
}

/**
 * Recovery Completed — archive of finished recovery/breakdown jobs (planner
 * BREAKDOWN lane, status COMPLETED). Rows move here from the Command Center
 * board the moment the SRT completes them; Reopen sends one back.
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function RecoveryCompletedPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const limit = 100;

  const { data, isLoading, isError, error } = useQuery<ApiResponse, Error>({
    queryKey: ['recovery-completed', search, page],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search.trim()) params.set('q', search.trim());
      const res = await fetch(`/api/recoveries/completed?${params.toString()}`);
      if (!res.ok) {
        const failed = (await res.json().catch(() => ({}))) as ApiResponse;
        throw new Error(failed.error ?? 'Failed to load');
      }
      const body = (await res.json().catch(() => ({}))) as ApiResponse;
      if (!body.success) throw new Error(body.error ?? 'Failed to load');
      return body;
    },
  });

  const reopenMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch('/api/detailing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: 'PENDING' }),
      });
      if (!res.ok) {
        const failed = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(failed.error ?? 'Reopen failed');
      }
      const body = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!body.success) throw new Error(body.error ?? 'Reopen failed');
    },
    onSuccess: () => {
      toast.success('Job reopened — back on the Command Center board');
      void queryClient.invalidateQueries({ queryKey: ['recovery-completed'] });
      void queryClient.invalidateQueries({ queryKey: ['detailing'] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Reopen failed'),
  });

  const rows = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="space-y-5 animate-fade-in page-container-fluid">
      <PageHeader
        eyebrow="Recovery & Breakdown"
        title="Recovery Completed"
        description={isLoading ? 'Loading…' : `${meta?.total ?? 0} jobs`}
      />

      <div className="card flex items-center gap-3 p-3">
        <Input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search vehicle, job ref, company, SRT, workshop…"
          aria-label="Search completed recoveries"
          className="flex-1"
        />
        <span className="shrink-0 text-xs text-neutral-400">{meta?.total ?? 0} jobs</span>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><Spinner size="lg" /></div>
      ) : isError ? (
        <EmptyState bare tone="error" title="Could not load" description={error.message} />
      ) : rows.length === 0 ? (
        <EmptyState
          bare
          title="No completed recoveries"
          description={search ? 'Nothing matches your search.' : 'Completed recovery jobs will appear here.'}
        />
      ) : (
        <>
          {/* Mobile cards */}
          <div className="card divide-y divide-neutral-100 md:hidden">
            {rows.map((r) => {
              const open = expandedId === r.id;
              return (
                <div key={r.id} className="px-4 py-3">
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={open}
                    onClick={() => setExpandedId(open ? null : r.id)}
                    onKeyDown={activateOnKey(() => setExpandedId(open ? null : r.id))}
                    className="interactive cursor-pointer"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold text-ink">{r.vehicle_number ?? '—'}</span>
                      <span className="font-mono text-xs text-neutral-400">{r.detail_id ?? ''}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-neutral-500">
                      {[r.company, r.completed_by, fmtCompleted(r.completed_at)].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  {open && <ExpandedDetail row={r} onReopen={() => reopenMutation.mutate(r.id)} reopening={reopenMutation.isPending} />}
                </div>
              );
            })}
          </div>

          {/* Desktop table */}
          <div className="crm-list-table hidden md:block">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="label-th p-3 text-left">Vehicle Number</th>
                  <th className="label-th p-3 text-left">Job Ref</th>
                  <th className="label-th p-3 text-left">Company</th>
                  <th className="label-th p-3 text-left">Job Scope</th>
                  <th className="label-th p-3 text-left">SRT / CCR</th>
                  <th className="label-th p-3 text-left">Completed</th>
                  <th className="label-th p-3 text-left">Workshop</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {rows.map((r) => {
                  const open = expandedId === r.id;
                  const toggle = () => setExpandedId(open ? null : r.id);
                  return (
                    <Fragment key={r.id}>
                      <tr
                        role="button"
                        tabIndex={0}
                        aria-expanded={open}
                        onClick={toggle}
                        onKeyDown={activateOnKey(toggle)}
                        className="interactive cursor-pointer bg-surface-raised hover:bg-neutral-50"
                      >
                        <td className="px-3 py-2.5 font-semibold text-ink">
                          <span className="flex items-center gap-1.5">
                            <svg
                              className={`size-3 shrink-0 text-neutral-400 transition-transform ${open ? 'rotate-90' : ''}`}
                              fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden
                            >
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                            </svg>
                            <span>
                              {r.vehicle_number ?? '—'}
                              {r.vehicle_model && (
                                <span className="block text-xs font-normal text-neutral-400">{r.vehicle_model}</span>
                              )}
                            </span>
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-neutral-500">{r.detail_id ?? '—'}</td>
                        <td className="px-3 py-2.5 text-neutral-600">{r.company ?? '—'}</td>
                        <td className="max-w-[220px] truncate px-3 py-2.5 text-neutral-600">
                          {r.job_scope || r.case_summary || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-neutral-600">{r.completed_by ?? r.attended_by ?? '—'}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-neutral-600">{fmtCompleted(r.completed_at)}</td>
                        <td className="px-3 py-2.5 text-neutral-600">{r.send_to_workshop ?? '—'}</td>
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={COLUMNS} className="bg-[var(--color-cream)]/40 px-4 py-3">
                            <ExpandedDetail row={r} onReopen={() => reopenMutation.mutate(r.id)} reopening={reopenMutation.isPending} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 text-sm">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Prev
              </Button>
              <span className="text-neutral-500">{meta.page} / {meta.totalPages}</span>
              <Button variant="secondary" size="sm" disabled={page >= meta.totalPages} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string | null }) {
  if (!value || !value.trim()) return null;
  return (
    <div>
      <p className="label-th">{label}</p>
      <p className="text-sm text-neutral-700">{value}</p>
    </div>
  );
}

function ExpandedDetail({
  row: r,
  onReopen,
  reopening,
}: {
  row: CompletedRecovery;
  onReopen: () => void;
  reopening: boolean;
}) {
  return (
    <div className="space-y-3 pt-2">
      <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
        <Field label="Job Date" value={r.job_date} />
        <Field label="Job Time" value={r.job_time} />
        <Field label="Job PIC" value={r.job_pic} />
        <Field label="Company" value={r.company} />
        <Field label="Attended By" value={r.attended_by} />
        <Field label="Customer" value={r.username} />
        <Field label="Contact" value={r.contact_number} />
        <Field label="User Email" value={r.user_email} />
        <Field label="Address" value={r.address ?? r.case_location} />
        <Field label="Return By" value={r.ret_by} />
        <Field label="Replacement" value={r.replacement_vehicle ? `${r.replacement_vehicle}${r.replacement_vehicle_model ? ` (${r.replacement_vehicle_model})` : ''}` : null} />
        <Field label="Repl. Location" value={r.rpl_veh_location} />
        <Field label="Back to Back" value={r.back_to_back} />
        <Field label="Recovery Status" value={r.recovery_status} />
        <Field label="Incident" value={r.case_summary} />
        <Field label="Action Taken" value={r.action_taken} />
        <Field label="Remarks" value={r.remarks} />
        <Field label="Veh Repl Remarks" value={r.veh_repl_remarks} />
      </div>

      {/* Attachments — the same photo trail the live card's Vehicle & Notes
          panel shows (visit photos + Front/Back/OBU checklist shots). */}
      {r.photo_urls.length > 0 && (
        <div className="rounded-lg border border-neutral-200 bg-surface-raised overflow-hidden">
          <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
            <h4 className="text-xs font-semibold text-ink">Attachments · {r.photo_urls.length}</h4>
          </div>
          <div className="px-4 py-3">
            <AttachmentGrid
              urls={r.photo_urls}
              captions={withChecklistCaptions(photoCaptionMap(r.workshop_scopes), r.checklist_photos)}
            />
          </div>
        </div>
      )}

      {/* Same detail sections the Command Center's expanded job shows — the
          SRT handoff trail, the movement history and the filed claims stay
          reviewable after the job leaves the board. */}
      <div className="rounded-lg border border-neutral-200 bg-surface-raised overflow-hidden">
        <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
          <h4 className="text-xs font-semibold text-ink">
            CCR/SRT Progress
            {r.detail_id && (
              <span className="ml-2 font-mono text-2xs font-semibold tracking-wider text-neutral-500">· {r.detail_id}</span>
            )}
          </h4>
        </div>
        <div className="px-4 py-3">
          <ScopeProgress jobId={r.id} workshopScopes={r.workshop_scopes} />
        </div>
      </div>

      <ClaimAllowanceCard jobId={r.id} jobLabel={r.detail_id ?? undefined} className="bg-surface-raised" />

      <div className="rounded-lg border border-neutral-200 bg-surface-raised overflow-hidden">
        <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
          <h4 className="text-xs font-semibold text-ink">Job Journey</h4>
        </div>
        <div className="px-4 py-3">
          <JobJourneyTimeline jobId={r.id} />
        </div>
      </div>

      <div className="flex justify-end">
        <Button size="sm" variant="secondary" onClick={onReopen} disabled={reopening}>
          {reopening ? 'Reopening…' : 'Reopen Job'}
        </Button>
      </div>
    </div>
  );
}
