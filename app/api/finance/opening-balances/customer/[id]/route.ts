// app/api/finance/opening-balances/customer/[id]/route.ts
// Role permissions: Setup › Roles › Finance › Opening Balances (see lib/services/finance/finance-access.ts).

import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { CustomerSupplierOpeningBalanceService } from "@/lib/services/finance/opening-balances/customer-supplier-opening-balance.service";
import { fail, jsonBody, obHandler } from "@/lib/services/finance/opening-balances/opening-balance-common";

const handleGET = obHandler(async ({ companyId, params }) => {
  const data = await CustomerSupplierOpeningBalanceService.get(companyId, "customer", params.id);
  if (!data) fail("Opening balance not found.", 404);
  return { data };
}, "Customer opening balance");

/** PUT { ...line }: changes an Open line. */
const handlePUT = obHandler(async ({ req, companyId, params }) => {
  const data = await CustomerSupplierOpeningBalanceService.update(companyId, "customer", params.id, await jsonBody(req));
  return { data, message: "Customer opening balance updated." };
}, "Update customer opening balance");

const handleDELETE = obHandler(async ({ companyId, params }) => {
  await CustomerSupplierOpeningBalanceService.delete(companyId, "customer", params.id);
  return { message: "Customer opening balance deleted." };
}, "Delete customer opening balance");

export const GET = withFinancePermission([["opening_balance", "view"]], handleGET);
export const PUT = withFinancePermission([["opening_balance", "edit"]], handlePUT);
export const DELETE = withFinancePermission([["opening_balance", "delete"]], handleDELETE);
