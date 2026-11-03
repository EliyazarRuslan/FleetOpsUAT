'use client';

import { useRouter } from 'next/navigation';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import AccidentTabBar, { type AccidentViewKey } from '@/components/accidents/AccidentTabBar';
import IncidentsView from './incidents/IncidentsView';

/** /accidents?tab=incidents — the incident-case register beside Backlog / Repair done (flag on). */
export default function IncidentsPage() {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();
  const onTab = (next: AccidentViewKey) => {
    // Replacing the query drops the incident filters, page and open case.
    if (next !== 'incidents') router.replace(`/accidents?tab=${next}`);
  };
  return (
    <Page>
      <PageHeader title="Accident" description="Incident cases · reported on the phone or opened here" />
      <AccidentTabBar activeTab="incidents" onTabChange={onTab} counts={{}} withIncidents />
      <IncidentsView />
    </Page>
  );
}
