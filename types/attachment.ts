// types/attachment.ts

export interface AttachmentRecord {
  id: string;
  module: string;
  record_id: string;
  folder: string;
  file_name: string | null;
  file_key: string | null;
  file_path: string | null;
  file_size: number | null;
  mime_type: string | null;
  created_at: string;
  created_by: string | null;
  created_by_name: string | null;
  /** Employee documents: when the document runs out (YYYY-MM-DD). */
  expiry_date?: string | null;
  /** Employee documents: whether the employee sees the file in the portal. */
  visible_to_employee: boolean;
}

export interface AttachmentFolderOption {
  id: string;
  name: string;
  sort_order: number;
  /** Files in this folder across all records of the module. */
  file_count: number;
}
