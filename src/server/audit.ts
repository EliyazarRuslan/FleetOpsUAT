import { getPool, sql } from '@/lib/db';

interface AuditEntry {
  userId: number;
  userEmail: string;
  userName: string;
  action: 'CREATE' | 'UPDATE' | 'DELETE';
  module: string;
  recordTable: string;
  recordId: string;
  fieldName?: string;
  oldValue?: string;
  newValue?: string;
  summary?: string;
}

/** Log a single audit entry */
export async function logAudit(entry: AuditEntry): Promise<void> {
  try {
    const pool = await getPool();
    await pool.request()
      .input('userId', sql.Int, entry.userId)
      .input('userEmail', sql.NVarChar, entry.userEmail)
      .input('userName', sql.NVarChar, entry.userName)
      .input('action', sql.NVarChar, entry.action)
      .input('module', sql.NVarChar, entry.module)
      .input('recordTable', sql.NVarChar, entry.recordTable)
      .input('recordId', sql.NVarChar, entry.recordId)
      .input('fieldName', sql.NVarChar, entry.fieldName || null)
      .input('oldValue', sql.NVarChar, entry.oldValue?.substring(0, 2000) || null)
      .input('newValue', sql.NVarChar, entry.newValue?.substring(0, 2000) || null)
      .input('summary', sql.NVarChar, entry.summary?.substring(0, 500) || null)
      .query(`
        INSERT INTO fc_audit_log (user_id, user_email, user_name, action, module, record_table, record_id, field_name, old_value, new_value, summary)
        VALUES (@userId, @userEmail, @userName, @action, @module, @recordTable, @recordId, @fieldName, @oldValue, @newValue, @summary)
      `);
  } catch {
    // Audit logging should never block the main operation
  }
}

/** Log multiple field changes from a PATCH */
export async function logPatchAudit(
  user: { userId: number; email: string; fullName?: string },
  module: string,
  recordTable: string,
  recordId: string,
  fields: Record<string, string>,
  fieldMap: Record<string, string>,
): Promise<void> {
  const userName = user.fullName || user.email;
  const entries = Object.entries(fields).reduce<AuditEntry[]>((acc, [key, value]) => {
    if (!fieldMap[key]) return acc;
    acc.push({
      userId: user.userId,
      userEmail: user.email,
      userName,
      action: 'UPDATE' as const,
      module,
      recordTable,
      recordId,
      fieldName: key,
      newValue: value,
      summary: `Updated ${key} to "${String(value).substring(0, 50)}"`,
    });
    return acc;
  }, []);

  if (entries.length === 0) return;

  try {
    const pool = await getPool();
    const request = pool.request();
    const valueRows: string[] = [];

    entries.forEach((entry, i) => {
      request
        .input(`userId${i}`, sql.Int, entry.userId)
        .input(`userEmail${i}`, sql.NVarChar, entry.userEmail)
        .input(`userName${i}`, sql.NVarChar, entry.userName)
        .input(`action${i}`, sql.NVarChar, entry.action)
        .input(`module${i}`, sql.NVarChar, entry.module)
        .input(`recordTable${i}`, sql.NVarChar, entry.recordTable)
        .input(`recordId${i}`, sql.NVarChar, entry.recordId)
        .input(`fieldName${i}`, sql.NVarChar, entry.fieldName || null)
        .input(`oldValue${i}`, sql.NVarChar, entry.oldValue?.substring(0, 2000) || null)
        .input(`newValue${i}`, sql.NVarChar, entry.newValue?.substring(0, 2000) || null)
        .input(`summary${i}`, sql.NVarChar, entry.summary?.substring(0, 500) || null);
      valueRows.push(
        `(@userId${i}, @userEmail${i}, @userName${i}, @action${i}, @module${i}, @recordTable${i}, @recordId${i}, @fieldName${i}, @oldValue${i}, @newValue${i}, @summary${i})`,
      );
    });

    await request.query(`
      INSERT INTO fc_audit_log (user_id, user_email, user_name, action, module, record_table, record_id, field_name, old_value, new_value, summary)
      VALUES ${valueRows.join(', ')}
    `);
  } catch {
    // Audit logging should never block the main operation
  }
}
