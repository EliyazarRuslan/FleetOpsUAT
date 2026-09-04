import { redirect } from 'next/navigation';

/**
 * The legacy Dashboards page was retired on 2026-09-04 and replaced by
 * /management-dashboard. Bookmarks and any stale nav cache land here.
 */
export default function DashboardsRedirectPage() {
  redirect('/management-dashboard');
}
