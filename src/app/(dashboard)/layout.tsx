import { headers } from 'next/headers';
import { THEME_BOOT_SOURCE } from '@/lib/theme/boot';
import DashboardClientLayout from './DashboardClientLayout';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <>
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_BOOT_SOURCE }} />
      <DashboardClientLayout>{children}</DashboardClientLayout>
    </>
  );
}
