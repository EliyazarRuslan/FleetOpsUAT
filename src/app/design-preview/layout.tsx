import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Design Preview — Goldbell FleetOps',
  description: 'Internal design direction preview for the FleetOps Command Center.',
  robots: { index: false, follow: false },
};

export default function DesignPreviewLayout({ children }: { children: React.ReactNode }) {
  return children;
}
