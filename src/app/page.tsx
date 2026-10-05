import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { TENANT } from '@/lib/tenant';
export const metadata: Metadata = {
  title: `${TENANT.name} ${TENANT.productName} Command Center`,
  description: `${TENANT.name} ${TENANT.productName} Command Center — operations dashboard.`,
};

export default function RootPage() {
  redirect('/command-center');
}
