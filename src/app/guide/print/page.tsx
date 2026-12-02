import type { Metadata } from 'next';
import { PrintView } from '../_components/PrintView';

export const metadata: Metadata = {
  title: 'Print · User Guide · FleetOps',
  description: 'The whole FleetOps guide on one page, ready to print or save as PDF.',
};

export default function PrintPage() {
  return <PrintView />;
}
