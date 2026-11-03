import type { Metadata } from 'next';
import JobView from './_components/JobView';

export const metadata: Metadata = {
  title: 'Job · Vendor portal · GBCR FleetOps',
  robots: { index: false, follow: false },
};

export default async function VendorJobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <JobView id={id} />;
}
