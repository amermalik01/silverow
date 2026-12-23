// lib/migration/migration.types.ts

export type MigrationModule = "PURCHASE_ORDER_LINES";

export type MigrationCellValue = string | number | boolean | null | undefined;

/** One spreadsheet row keyed by its header text. `__row` is the Excel row number. */
export type MigrationRow = Record<string, MigrationCellValue>;

export interface MigrationContext {
  company_id: string;
  user_id?: string;
  purchase_order_id: string;
  /** Import the valid rows and leave out the rows with errors (otherwise nothing is imported). */
  skip_invalid?: boolean;
}

export interface MigrationRowResult {
  /** Excel row number (the header is row 1). */
  row: number;
  success: boolean;
  data?: unknown;
  errors: string[];
}

export interface MigrationResult {
  total: number;
  success: number;
  failed: number;
  rows: MigrationRowResult[];
}

export interface MigrationHandler {
  validate(rows: MigrationRow[], context: MigrationContext): Promise<MigrationRowResult[]>;
  execute(rows: MigrationRow[], context: MigrationContext): Promise<MigrationResult>;
}

export interface MigrationUploadResponse {
  rows: MigrationRow[];
  headers?: string[];
  error?: string;
}

export type MigrationExecuteResponse = MigrationResult & { error?: string };

/** An error the user can act on (wrong order state, bad file); the routes return its status. */
export class MigrationError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 422 = 400,
  ) {
    super(message);
  }
}
