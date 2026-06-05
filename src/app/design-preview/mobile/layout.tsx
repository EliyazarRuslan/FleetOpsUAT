import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Mobile Design Preview — Goldbell FleetOps',
  description: 'Side-by-side mobile design variant preview.',
  robots: { index: false, follow: false },
};

export default function MobileDesignPreviewLayout({ children }: { children: React.ReactNode }) {
  return children;
}
