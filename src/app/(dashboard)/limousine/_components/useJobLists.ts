'use client';

import { useState } from 'react';
import type { SearchJob } from '../_lib/limousineBookings';
import type { LimousineTab } from '../_lib/limousineTabs';
import { DEFAULT_JOB_LIST_FILTERS, type JobListFilters } from './JobListControls';
import type { JobListView } from './LimousineJobList';

/**
 * The Limousine and Chauffeur Jobs lists: their filters (Time range · Status ·
 * Company · Job ID · Sort by, kept apart for each), the open rows, and the
 * header searches that narrow them.
 */
export function useJobLists(setActiveTab: (tab: LimousineTab) => void, onEdit: JobListView['onEdit']) {
  const [existingFilters, setExistingFilters] = useState<JobListFilters>(DEFAULT_JOB_LIST_FILTERS);
  const [chauffeurFilters, setChauffeurFilters] = useState<JobListFilters>(DEFAULT_JOB_LIST_FILTERS);
  const [chargesJobId, setChargesJobId] = useState<string | null>(null);
  const [expandedJobs, setExpandedJobs] = useState<ReadonlySet<string>>(() => new Set());
  // A chauffeur job whose details open (from the header Job ID search).
  const [chauffeurFocus, setChauffeurFocus] = useState<{ id: string } | null>(null);

  const view: JobListView = {
    expanded: expandedJobs,
    onToggle: (id) => setExpandedJobs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    }),
    chargesJobId,
    onCharges: setChargesJobId,
    onEdit,
  };

  return {
    existingFilters, setExistingFilters, chauffeurFilters, setChauffeurFilters, chauffeurFocus, view,
    /** Company search → Limousine Jobs, listing every job under that account (other filters cleared, the sort kept).
     *  The Chauffeur Jobs list is narrowed to the same account. */
    showCompanyJobs(company: string) {
      const narrow = (prev: JobListFilters): JobListFilters => ({ ...DEFAULT_JOB_LIST_FILTERS, sort: prev.sort, company });
      setExistingFilters(narrow);
      setChauffeurFilters(narrow);
      setActiveTab('existing');
    },
    /** One job in its Jobs list (narrowed to it, other filters cleared, the sort kept), with its details open. */
    openJob(job: Pick<SearchJob, 'kind' | 'id' | 'jobCode'>) {
      const narrow = (prev: JobListFilters): JobListFilters => ({ ...DEFAULT_JOB_LIST_FILTERS, sort: prev.sort, jobId: job.jobCode });
      if (job.kind === 'limousine') {
        setExistingFilters(narrow);
        setExpandedJobs((prev) => new Set(prev).add(job.id));
        setActiveTab('existing');
      } else {
        setChauffeurFilters(narrow);
        setChauffeurFocus({ id: job.id });
        setActiveTab('chauffeur-existing');
      }
    },
  };
}
