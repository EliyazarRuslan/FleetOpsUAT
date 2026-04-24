'use client';

import PageHeader from '@/components/ui/PageHeader';
import AccidentsTab from '@/components/fleet/tabs/AccidentsTab';

export default function AccidentsPage() {
  return (
    <div className="page-container-fluid animate-fade-in">
      <PageHeader
        eyebrow="Accidents"
        title="Accident Register"
        description="Open claims, insurance tracking, workshop status, and close-out evidence."
      />
      <div className="card overflow-hidden p-0">
        <AccidentsTab />
      </div>
    </div>
  );
}
