import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './guide.css';
import './guide-shot.css';
import './guide-pages.css';
import GuideRoot from './_components/GuideRoot';

const fraunces = localFont({
  src: '../fonts/Fraunces-latin.woff2',
  variable: '--font-fraunces',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'User Guide · FleetOps',
  description: 'A plain-English guide to FleetOps for new staff.',
};

export default function GuideLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${fraunces.variable} ug-root`}>
      <GuideRoot>{children}</GuideRoot>
    </div>
  );
}
