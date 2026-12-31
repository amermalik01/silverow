// lib/services/hr/expense-receipt.service.ts
// Receipts on expense claims. Reached from the Employee Portal (my own claim) and from HR → Expenses,
// so each step first tries the person's own claims, then their Expenses permissions.

import { authorize, type AuthContext } from "@/lib/auth/authorize";
import { authorizeSelf } from "@/lib/auth/self";
import { runQuery } from "@/lib/db";

import { ExpenseError } from "./expense-error";
import { ExpenseService } from "./expense.service";
import type { StoredFile, UploadedFile } from "./employee-document.service";
import { resolveScope, withTransaction } from "./hr-scope";

type Access = { ctx: AuthContext; ownDraftsOnly: boolean };

/** Ways the signed-in person may reach a claim, their own first. */
async function waysIn(purpose: "view" | "change"): Promise<Access[]> {
  const ways: Access[] = [];
  const self = await authorizeSelf();
  if (self.ok) ways.push({ ctx: self.ctx, ownDraftsOnly: false });

  if (purpose === "view") {
    const view = await authorize("employee_expenses.view");
    if (view.ok) ways.push({ ctx: view.ctx, ownDraftsOnly: false });
    return ways;
  }

  const edit = await authorize("employee_expenses.edit");
  if (edit.ok) return [...ways, { ctx: edit.ctx, ownDraftsOnly: false }];
  const create = await authorize("employee_expenses.create");
  return create.ok ? [...ways, { ctx: create.ctx, ownDraftsOnly: true }] : ways;
}

/** Runs `work` through the first way in that reaches the claim. */
async function through<T>(ways: Access[], work: (access: Access) => Promise<T>): Promise<T> {
  for (const access of ways) {
    try {
      return await work(access);
    } catch (err) {
      if (!(err instanceof ExpenseError) || err.status !== 404) throw err;
    }
  }
  throw new ExpenseError("This receipt was not found.", 404);
}

export class ExpenseReceiptService {
  /** Checks a receipt may be added to this line, before the file is uploaded. */
  static async authorizeUpload(claimId: string, lineId: string): Promise<{ userId: string; companyId: string }> {
    return through(await waysIn("change"), async ({ ctx, ownDraftsOnly }) => {
      const scope = await resolveScope(ctx);
      return withTransaction(async (client) => {
        await ExpenseService.lockForChange(client, ctx, scope, claimId, ownDraftsOnly);
        const line = await client.query(`SELECT 1 FROM hr_expense_lines WHERE id = $1 AND claim_id = $2`, [lineId, claimId]);
        if (!line.rows.length) throw new ExpenseError("Save the expense line before adding its receipt.", 400);
        return { userId: ctx.userId, companyId: ctx.companyId };
      });
    });
  }

  static async add(
    owner: { userId: string; companyId: string; claimId: string; lineId: string },
    file: UploadedFile,
  ): Promise<string> {
    const result = await runQuery<{ id: string }>(
      `
      INSERT INTO hr_expense_receipts (company_id, claim_id, line_id, file_name, file_key, file_path, file_size, mime_type, uploaded_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING id
      `,
      [owner.companyId, owner.claimId, owner.lineId, file.name.slice(0, 255), file.key, file.url, file.size, file.type, owner.userId],
    );
    return result.rows[0].id;
  }

  static async file(id: string): Promise<StoredFile> {
    const found = await runQuery<StoredFile & { claim_id: string; company_id: string }>(
      `SELECT id, claim_id, company_id, file_name, file_path, mime_type FROM hr_expense_receipts WHERE id = $1`,
      [id],
    );
    const receipt = found.rows[0];
    if (!receipt) throw new ExpenseError("This receipt was not found.", 404);

    return through(await waysIn("view"), async ({ ctx }) => {
      await ExpenseService.find(ctx, receipt.claim_id);
      return receipt;
    });
  }

  /** Takes a receipt off a claim, or puts it back. */
  static async setRemoved(id: string, removed: boolean): Promise<void> {
    const found = await runQuery<{ claim_id: string }>(`SELECT claim_id FROM hr_expense_receipts WHERE id = $1`, [id]);
    const claimId = found.rows[0]?.claim_id;
    if (!claimId) throw new ExpenseError("This receipt was not found.", 404);

    await through(await waysIn("change"), async ({ ctx, ownDraftsOnly }) => {
      const scope = await resolveScope(ctx);
      await withTransaction(async (client) => {
        await ExpenseService.lockForChange(client, ctx, scope, claimId, ownDraftsOnly);
        await client.query(`UPDATE hr_expense_receipts SET removed_at = CASE WHEN $2 THEN now() END WHERE id = $1`, [id, removed]);
      });
    });
  }
}
