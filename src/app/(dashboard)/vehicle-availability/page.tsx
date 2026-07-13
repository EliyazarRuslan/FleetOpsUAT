import { redirect } from 'next/navigation';

/**
 * The Vehicle Availability register now lives inside the combined
 * "Vehicle Availability & Replacement" module. Old deep links
 * (?tab=available|loust|long-term) keep working.
 */
export default async function VehicleAvailabilityRedirect({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  redirect(`/replacements?tab=${tab && ['close-rental', 'available', 'loust', 'long-term'].includes(tab) ? tab : 'available'}`);
}
