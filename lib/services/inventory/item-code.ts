// lib/services/inventory/item-code.ts
// Each item code is used once per company (db/migrations/010_item_code_unique.sql).

import { DatabaseError } from "pg";

/** The unique index that keeps item codes apart. */
export const ITEM_CODE_INDEX = "uq_items_company_item_code";

/** True when saving failed because another item already has this code. */
export function isItemCodeTaken(err: unknown): boolean {
  return err instanceof DatabaseError && err.code === "23505" && err.constraint === ITEM_CODE_INDEX;
}

/** What to tell the person when the code is taken. */
export function itemCodeTakenMessage(code: string | null | undefined): string {
  return code ? `Item code ${code} is already used by another item. Use a different code, or tick Auto.` : "That item code is already used by another item.";
}
