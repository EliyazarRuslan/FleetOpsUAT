'use client';

import { useQuery } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import { modalTitle } from '@/components/ui/dialogClose';
import CaseHistory from '@/components/ui/case/CaseHistory';
import { fromAuditHistory, type AuditHistoryInput } from '@/components/ui/case/historyEvents';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';

/** Entries per page — a long-running job pages instead of scrolling. */
const PAGE_SIZE = 10;

/** Full per-job history: who created the job, reasoned actions (with
 *  comments), status updates and schedule moves — newest first, paged, so the
 *  modal opens on the latest activity. */
export default function JobHistoryModal({ jobId, vehicleNumber, onClose }: { jobId: string; vehicleNumber?: string | null; onClose: () => void }) {
  const query = useQuery<{ success: boolean; data: AuditHistoryInput[] }>({
    queryKey: ['job-history', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/history?id=${encodeURIComponent(jobId)}`);
      if (!res.ok) throw new Error('Failed to load history');
      return res.json();
    },
  });
  // Older rows report the actor as an email; the server resolves current
  // names into `actorName`, the directory covers anything it could not.
  const people = usePeopleDirectory();
  const events = fromAuditHistory(
    (query.data?.data ?? []).map((e) => ({ ...e, actorName: e.actorName || (e.actor ? people.name(e.actor) : null) })),
  );

  return (
    <Modal open onClose={onClose} title={modalTitle('Job history', vehicleNumber)} size="md">
      <CaseHistory
        events={events}
        title="Job history"
        showTitle={false}
        loading={query.isLoading}
        error={query.isError ? 'Could not load the job history.' : null}
        onRetry={() => void query.refetch()}
        emptyText="No history recorded for this job yet."
        pageSize={PAGE_SIZE}
      />
    </Modal>
  );
}
