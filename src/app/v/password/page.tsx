import type { Metadata } from 'next';
import AuthShell from '../_components/AuthShell';
import PasswordForm from '../_components/PasswordForm';

export const metadata: Metadata = {
  title: 'Change password · Vendor portal · GBCR FleetOps',
  robots: { index: false, follow: false },
};

export default function VendorPasswordPage() {
  return (
    <AuthShell
      eyebrow="Account security"
      headline="A password that is yours alone."
      lede="It protects your quotations and the vehicles in your care. Twelve characters or more — a short sentence works well."
      showMark={false}
    >
      <PasswordForm />
    </AuthShell>
  );
}
