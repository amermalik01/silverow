// app/api/finance/opening-balances/gl/[id]/route.ts
// Role permissions: Setup › Roles › Finance › Opening Balances (see lib/services/finance/finance-access.ts).

import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { GLAccountOpeningBalanceService } from "@/lib/services/finance/opening-balances/gl/gl-account-opening-balance.service";
import { fail, jsonBody, obHandler } from "@/lib/services/finance/opening-balances/opening-balance-common";

/** PUT { ...line }: changes an Open line. */
const handlePUT = obHandler(async ({ req, companyId, params }) => {
  const body = await jsonBody(req);
  if (!body || typeof body !== "object" || Array.isArray(body)) fail("Invalid request body.");
  const line = body as Record<string, unknown>;
  const [data] = await GLAccountOpeningBalanceService.save(companyId, { lines: [{ ...line, id: params.id }] });
  return { data, message: "G/L account opening balance updated." };
}, "Update G/L account opening balance");

const handleDELETE = obHandler(async ({ companyId, params }) => {
  await GLAccountOpeningBalanceService.delete(companyId, params.id);
  return { message: "G/L account opening balance deleted." };
}, "Delete G/L account opening balance");

export const PUT = withFinancePermission([["opening_balance", "edit"]], handlePUT);
export const DELETE = withFinancePermission([["opening_balance", "delete"]], handleDELETE);
