// app/api/finance/opening-balances/bank/[id]/route.ts
// Role permissions: Setup › Roles › Finance › Opening Balances (see lib/services/finance/finance-access.ts).

import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { BankOpeningBalanceService } from "@/lib/services/finance/opening-balances/bank/bank-opening-balance.service";
import { fail, jsonBody, obHandler } from "@/lib/services/finance/opening-balances/opening-balance-common";

const handleGET = obHandler(async ({ companyId, params }) => {
  const data = await BankOpeningBalanceService.get(companyId, params.id);
  if (!data) fail("Opening balance not found.", 404);
  return { data };
}, "Bank opening balance");

/** PUT { ...line }: changes an Open line. */
const handlePUT = obHandler(async ({ req, companyId, params }) => {
  const data = await BankOpeningBalanceService.update(companyId, params.id, await jsonBody(req));
  return { data, message: "Bank opening balance updated." };
}, "Update bank opening balance");

const handleDELETE = obHandler(async ({ companyId, params }) => {
  await BankOpeningBalanceService.delete(companyId, params.id);
  return { message: "Bank opening balance deleted." };
}, "Delete bank opening balance");

export const GET = withFinancePermission([["opening_balance", "view"]], handleGET);
export const PUT = withFinancePermission([["opening_balance", "edit"]], handlePUT);
export const DELETE = withFinancePermission([["opening_balance", "delete"]], handleDELETE);
