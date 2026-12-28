// lib/services/attachments/attachment.service.ts
// Files kept against any record (prospect, leave request, …). The files themselves live in
// UploadThing; this keeps the list of them per company, module and record.

import { runQuery } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/authorize";
import type { AttachmentFolderOption, AttachmentRecord } from "@/types/attachment";

const DEFAULT_FOLDER = "General";

export interface NewAttachment {
  module: string;
  recordId: string;
  folder: string;
  fileName: string;
  fileKey: string;
  filePath: string;
  fileSize: number;
  mimeType: string;
}

export class AttachmentService {
  static async list(ctx: AuthContext, module: string, recordId: string): Promise<AttachmentRecord[]> {
    const result = await runQuery<AttachmentRecord>(
      `
      SELECT a.id, a.module, a.record_id, COALESCE(a.folder, '${DEFAULT_FOLDER}') AS folder,
             a.file_name, a.file_key, a.file_path, a.file_size, a.mime_type,
             a.created_at, a.uploaded_by AS created_by, u.name AS created_by_name,
             -- employee-document columns, read so the list still works where they don't exist yet
             LEFT(to_jsonb(a)->>'expiry_date', 10) AS expiry_date,
             COALESCE((to_jsonb(a)->>'visible_to_employee')::boolean, false) AS visible_to_employee
      FROM attachments a
      LEFT JOIN users u ON u.id = a.uploaded_by
      WHERE a.company_id = $1 AND a.module = $2 AND a.record_id = $3
      ORDER BY a.created_at DESC
      `,
      [ctx.companyId, module, recordId],
    );

    return result.rows;
  }

  /** How many files each record has, for showing a paperclip count in lists. */
  static async counts(companyId: string, module: string, recordIds: string[]): Promise<Map<string, number>> {
    if (!recordIds.length) return new Map();

    const result = await runQuery<{ record_id: string; count: number }>(
      `
      SELECT record_id, count(*)::int AS count
      FROM attachments
      WHERE company_id = $1 AND module = $2 AND record_id = ANY($3::uuid[])
      GROUP BY record_id
      `,
      [companyId, module, recordIds],
    );

    return new Map(result.rows.map((r) => [r.record_id, r.count]));
  }

  /** Folders set up for a module; "General" when none are. */
  static async folders(ctx: AuthContext, module: string): Promise<AttachmentFolderOption[]> {
    const result = await runQuery<AttachmentFolderOption>(
      `
      SELECT f.id, f.name, f.sort_order,
             (SELECT count(*)::int FROM attachments a
              WHERE a.company_id = f.company_id AND a.module = $2 AND lower(a.folder) = lower(f.name)) AS file_count
      FROM attachment_folders f
      WHERE f.company_id = $1 AND f.scope = $2
      ORDER BY f.sort_order, f.name
      `,
      [ctx.companyId, module],
    );

    if (result.rows.length) return result.rows;

    return [{ id: "general", name: DEFAULT_FOLDER, sort_order: 0, file_count: 0 }];
  }

  static async add(ctx: AuthContext, file: NewAttachment): Promise<string> {
    const result = await runQuery<{ id: string }>(
      `
      INSERT INTO attachments (company_id, module, record_id, folder, file_name, file_key, file_path, file_size, mime_type, uploaded_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING id
      `,
      [
        ctx.companyId,
        file.module,
        file.recordId,
        file.folder || DEFAULT_FOLDER,
        file.fileName,
        file.fileKey,
        file.filePath,
        file.fileSize,
        file.mimeType,
        ctx.userId,
      ],
    );

    return result.rows[0].id;
  }
}
