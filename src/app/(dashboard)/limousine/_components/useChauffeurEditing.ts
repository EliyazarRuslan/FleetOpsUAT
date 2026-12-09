'use client';

import { useRef, useState } from 'react';
import type { ChauffeurJob } from '@/lib/chauffeurJobs';
import type { LimousineTab } from '../_lib/limousineTabs';

/** The chauffeur job open in Edit Details — kept while switching tabs, as on Limousine. */
export function useChauffeurEditing(setActiveTab: (tab: LimousineTab) => void) {
  const [editing, setEditing] = useState<ChauffeurJob | null>(null);
  const [listMessage, setListMessage] = useState('');
  // Opened from the Calendar: Back / Save return there. Read only when the edit closes.
  const fromCalendar = useRef(false);

  return {
    editing,
    listMessage,
    start(j: ChauffeurJob, { fromCalendar: calendar = false } = {}) {
      fromCalendar.current = calendar;
      setEditing(j);
      setListMessage('');
      setActiveTab('chauffeur-edit');
    },
    /** Back to where it was opened from — the Calendar or the Jobs list. */
    stop(message: string) {
      const back = fromCalendar.current ? 'calendar' : 'chauffeur-existing';
      setEditing(null);
      setListMessage(message);
      setActiveTab(back);
    },
  };
}
