import StatementEditor from './_components/StatementEditor';

/** Office SAS entry: fill or complete one accident statement with the driver present (spec 2026-10-23 §4–§5). */
export default async function StatementPage({ params }: { params: Promise<{ caseId: string; reportId: string }> }) {
  const { caseId, reportId } = await params;
  return <StatementEditor key={`${caseId}:${reportId}`} caseId={caseId} reportId={reportId} />;
}
