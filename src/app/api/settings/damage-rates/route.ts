// Settings → Damage rate card: list (spec 2026-10-26 §2 decision 2–3, §9).
// super_admin only; 404 while the flag is off or the schema is missing.
import { NextRequest } from 'next/server';
import { requireRole } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { damageBillingEnabled } from '@/lib/damageBilling/flag';
import { getNumberSetting } from '@/server/appSettings';
import { listRates } from '@/server/damageBilling/rates';
import { vendorJson } from '@/server/vendorPortal/guard';
import { errorResponse, notFound } from './respond';

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);
    if (!damageBillingEnabled()) return notFound();
    const card = await listRates(await getReadPool());
    if (!card.ready) return notFound();
    const [gstRate, priceNeededManagerThreshold] = await Promise.all([
      getNumberSetting('damage_billing.gst_rate'),
      getNumberSetting('damage_billing.price_needed_manager_threshold'),
    ]);
    return vendorJson({ success: true, data: { rates: card.rates, gstRate, priceNeededManagerThreshold } });
  } catch (error) {
    return errorResponse(error, 'GET');
  }
}
