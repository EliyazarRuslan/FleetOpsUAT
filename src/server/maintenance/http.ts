import { NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { ZodError } from 'zod';
import { MaintenanceError } from './errors';
export function maintenanceErrorResponse(error: unknown) {
  if (error instanceof AuthError || error instanceof MaintenanceError)
    return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  if (error instanceof ZodError || error instanceof SyntaxError)
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof ZodError
            ? error.issues.map((i) => i.message).join('; ')
            : 'Invalid JSON request.',
      },
      { status: 400 }
    );
  const dbError = error as { number?: number; message?: string };
  if (dbError?.number === 208 && /fc_maintenance_/.test(dbError.message ?? ''))
    return NextResponse.json(
      {
        success: false,
        error:
          'Preventive maintenance is awaiting its database migration. Contact your administrator.',
      },
      { status: 503 }
    );
  if ([1205, 2601, 2627].includes(dbError?.number ?? 0))
    return NextResponse.json(
      { success: false, error: 'A concurrent update occurred. Reload and retry.' },
      { status: 409 }
    );
  console.error('Preventive maintenance request failed', error);
  return NextResponse.json(
    { success: false, error: 'Unable to process preventive maintenance. Please retry.' },
    { status: 500 }
  );
}
