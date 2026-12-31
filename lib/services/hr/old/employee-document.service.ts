// lib/services/hr/employee-document.service.ts
// Files on an employee's record. The employee sees the ones they added and the ones HR shares with them;
// everything else on the record stays with HR.

import { runQuery } from "@/lib/db";
import type { SelfContext } from "@/lib/auth/self";
import type { DocumentCategory, EmployeeDocumentUpdate, MyDocument } from "@/types/hr/employee-document";

const MODULE = "employee";

/** The files the signed-in person may see: $1 = their user, $2 = their company. */
const MY_FILES = `
  FROM attachments a
  INNER JOIN users me ON me.id = $1 AND me.company_id = $2 AND me.employee_id = a.record_id
  WHERE a.company_id = $2 AND a.module = '${MODULE}' AND a.visible_to_employee
`;

export interface StoredFile {
  id: string;
  file_name: string;
  file_path: string;
  mime_type: string | null;
}

export interface UploadedFile {
  name: string;
  key: string;
  url: string;
  size: number;
  type: string;
}

export class EmployeeDocumentService {
  /** The employee record behind a login, or null when it isn't linked to one. */
  static async myEmployeeId(self: SelfContext): Promise<string | null> {
    const result = await runQuery<{ id: string }>(
      `
      SELECT e.id FROM users u
      INNER JOIN employees e ON e.id = u.employee_id AND e.company_id = u.company_id
      WHERE u.id = $1 AND u.company_id = $2
      `,
      [self.userId, self.companyId],
    );
    return result.rows[0]?.id ?? null;
  }

  static async mine(self: SelfContext): Promise<MyDocument[]> {
    const result = await runQuery<MyDocument>(
      `
      SELECT a.id, COALESCE(a.file_name, 'File') AS file_name, COALESCE(a.folder, 'General') AS category,
             a.mime_type, a.file_size, a.created_at, to_char(a.expiry_date, 'YYYY-MM-DD') AS expiry_date,
             COALESCE(a.uploaded_by = $1, false) AS mine,
             (SELECT d.downloaded_at FROM attachment_downloads d
              WHERE d.attachment_id = a.id AND d.user_id = $1) AS downloaded_at
      ${MY_FILES}
      ORDER BY a.created_at DESC
      `,
      [self.userId, self.companyId],
    );
    return result.rows;
  }

  /** One of my files, to open or download; null when it isn't mine to see. */
  static async myFile(self: SelfContext, id: string): Promise<StoredFile | null> {
    const result = await runQuery<StoredFile>(
      `SELECT a.id, COALESCE(a.file_name, 'File') AS file_name, a.file_path, a.mime_type
       ${MY_FILES} AND a.id = $3 AND a.file_path IS NOT NULL`,
      [self.userId, self.companyId, id],
    );
    return result.rows[0] ?? null;
  }

  static async logDownload(self: SelfContext, id: string): Promise<void> {
    await runQuery(
      `
      INSERT INTO attachment_downloads (attachment_id, user_id, company_id)
      VALUES ($1, $2, $3)
      ON CONFLICT (attachment_id, user_id) DO UPDATE SET downloaded_at = now()
      `,
      [id, self.userId, self.companyId],
    );
  }

  /** A file the employee added to their own record. HR sees it on the employee's Documents too. */
  static async addMine(
    owner: { userId: string; companyId: string; employeeId: string },
    file: UploadedFile,
    details: { category: DocumentCategory; expiry_date: string | null },
  ): Promise<void> {
    await runQuery(
      `
      INSERT INTO attachments (company_id, module, record_id, folder, file_name, file_key, file_path, file_size,
                               mime_type, uploaded_by, expiry_date, visible_to_employee)
      VALUES ($1, '${MODULE}', $2, $3, $4, $5, $6, $7, $8, $9, $10, true)
      `,
      [
        owner.companyId,
        owner.employeeId,
        details.category,
        file.name,
        file.key,
        file.url,
        file.size,
        file.type,
        owner.userId,
        details.expiry_date,
      ],
    );
  }

  /** HR: category, expiry date and whether the employee can see the file. False when there is no such file. */
  static async update(
    companyId: string,
    employeeId: string,
    documentId: string,
    change: EmployeeDocumentUpdate,
  ): Promise<boolean> {
    const result = await runQuery<{ id: string }>(
      `
      UPDATE attachments SET
        folder = COALESCE($4, folder),
        expiry_date = CASE WHEN $5 THEN $6::date ELSE expiry_date END,
        visible_to_employee = COALESCE($7, visible_to_employee)
      WHERE company_id = $1 AND module = '${MODULE}' AND record_id = $2 AND id = $3
      RETURNING id
      `,
      [
        companyId,
        employeeId,
        documentId,
        change.category ?? null,
        change.expiry_date !== undefined,
        change.expiry_date ?? null,
        change.visible_to_employee ?? null,
      ],
    );
    return result.rows.length > 0;
  }
}
