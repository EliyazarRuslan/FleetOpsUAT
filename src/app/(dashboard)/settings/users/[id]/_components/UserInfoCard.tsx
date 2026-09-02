import Input from '@/components/ui/Input';
import DetailCard from './DetailCard';
import type { Draft, SetDraftField } from './draft';

/** Editable profile fields: names, primary email, mobile phone. */
export default function UserInfoCard({ draft, set }: { draft: Draft; set: SetDraftField }) {
  return (
    <DetailCard title="User Information">
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="First Name"
          required
          value={draft.firstName}
          onChange={(e) => set('firstName', e.target.value)}
        />
        <Input
          label="Last Name"
          value={draft.lastName}
          onChange={(e) => set('lastName', e.target.value)}
        />
        <Input
          className="sm:col-span-2"
          label="Primary Email"
          required
          type="email"
          value={draft.email}
          onChange={(e) => set('email', e.target.value)}
        />
        <Input
          label="Mobile Phone"
          type="tel"
          value={draft.phone}
          onChange={(e) => set('phone', e.target.value)}
        />
      </div>
    </DetailCard>
  );
}
