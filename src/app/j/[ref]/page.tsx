import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getPool, sql } from '@/lib/db';

import { pageTitle } from '@/lib/tenant';
type Row = {
  token: string;
  revoked_at: Date | string | null;
  expires_at: Date | string | null;
};

export const metadata: Metadata = {
  title: pageTitle('CCR/SRT Job'),
  description: 'Short-link redirect for CCR/SRT job tokens.',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function ShortRefRedirect({
  params,
}: {
  params: Promise<{ ref: string }>;
}) {
  const { ref } = await params;
  // CRSVC/CRBD/CRRTL are 5-digit; CRSR is 7 — one lower bound covers both.
  if (!/^(CRSVC|CRBD|CRRTL|CRSR)\d{5,}$/u.test(ref)) notFound();

  const pool = await getPool();
  const r = await pool
    .request()
    .input('ref', sql.VarChar(20), ref)
    .query<Row>(`
      SELECT TOP 1 token, revoked_at, expires_at
      FROM fc_runner_tokens
      WHERE job_ref = @ref
    `);
  const row = r.recordset[0];
  if (!row) notFound();

  // Let the /r/[token] page handle revoked/expired states for consistent UI.
  redirect(`/r/${row.token}`);
}
