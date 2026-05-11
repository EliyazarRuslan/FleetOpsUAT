import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

export const metadata: Metadata = {
  title: 'Goldbell FleetOps Command Center',
  description: 'Goldbell FleetOps Command Center — operations dashboard.',
};

export default function RootPage() {
  redirect('/command-center');
}
