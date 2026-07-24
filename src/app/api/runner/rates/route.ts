import { NextResponse } from 'next/server';
import { getReadPool } from '@/lib/db';

type RateRow = {
  key_name: string;
  label: string | null;
  amount_sgd: number;
};

export async function GET(): Promise<NextResponse> {
  try {
    const pool = await getReadPool();
    const r = await pool.request().query<RateRow>(`
      SELECT key_name, label, amount_sgd
      FROM fc_runner_rates
      WHERE active = 1
      ORDER BY key_name
    `);

    const rates: Record<string, { label: string | null; amount: number }> = {};
    for (const row of r.recordset) {
      rates[row.key_name] = { label: row.label, amount: Number(row.amount_sgd) };
    }
    return NextResponse.json({ success: true, data: rates });
  } catch (err) {
    // Log internals server-side; never leak raw DB error text to the client.
    console.error('[runner rates] load failed:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load rates' },
      { status: 500 },
    );
  }
}
