import type { Metadata } from 'next';
import AuthShell from '../_components/AuthShell';
import LoginForm from '../_components/LoginForm';

export const metadata: Metadata = {
  title: 'Sign in · Vendor portal · GBCR FleetOps',
  robots: { index: false, follow: false },
};

export default function VendorLoginPage() {
  return (
    <AuthShell
      eyebrow="Workshop partners"
      headline="Every quote, on the record."
      lede="Write quotations, follow Goldbell's approvals and hand vehicles back — one ledger shared with our workshop desk."
    >
      <LoginForm />
    </AuthShell>
  );
}
