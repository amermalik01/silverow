// types/hr/employee-document.ts
// Files on an employee's record, as the employee sees them in Employee Portal → My Documents.

/** Kinds of employee document. Stored as the file's folder. */
export const DOCUMENT_CATEGORIES = ["Contracts", "Payroll", "Policies", "IDs", "Letters", "General"] as const;

export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export interface MyDocument {
  id: string;
  file_name: string;
  category: string;
  mime_type: string | null;
  file_size: number | null;
  created_at: string;
  /** yyyy-MM-dd */
  expiry_date: string | null;
  /** True when I added it myself. */
  mine: boolean;
  /** When I last downloaded it. */
  downloaded_at: string | null;
}

/** What HR can change about a file on an employee's record. */
export interface EmployeeDocumentUpdate {
  category?: DocumentCategory;
  expiry_date?: string | null;
  visible_to_employee?: boolean;
}
