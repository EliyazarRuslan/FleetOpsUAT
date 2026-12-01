'use client';

import { useRouter } from 'next/navigation';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';

/** Header with Back + a scrolling column for a guide screen. */
export default function GuideShell({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  const router = useRouter();
  const back = () => {
    if (window.history.length > 1) router.back();
    else router.push('/m/help');
  };
  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader title={title} subtitle={subtitle} leading={<MobileBackButton onClick={back} />} />
      <div className="flex flex-col gap-5 px-4 pb-8 pt-4">{children}</div>
    </div>
  );
}
