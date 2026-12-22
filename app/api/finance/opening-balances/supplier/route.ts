// app/api/finance/opening-balances/supplier/route.ts
// Role permissions: Setup › Roles › Finance › Opening Balances (see lib/services/finance/finance-access.ts).

import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { CustomerSupplierOpeningBalanceService } from "@/lib/services/finance/opening-balances/customer-supplier-opening-balance.service";
import { jsonBody, obHandler } from "@/lib/services/finance/opening-balances/opening-balance-common";

/** GET ?status=Open|Posted&party_id= */
const handleGET = obHandler(async ({ req, companyId }) => {
  const sp = new URL(req.url).searchParams;
  const status = sp.get("status");
  const data = await CustomerSupplierOpeningBalanceService.list(companyId, "supplier", {
    partyId: sp.get("party_id") || undefined,
    status: status === "Open" || status === "Posted" ? status : undefined,
  });
  return { data };
}, "Supplier opening balances");

/** POST { lines: [...] }: saves new Open lines. */
const handlePOST = obHandler(async ({ req, companyId }) => {
  const data = await CustomerSupplierOpeningBalanceService.create(companyId, "supplier", await jsonBody(req));
  return { status: 201, data, message: `${data.length} supplier opening balance line${data.length === 1 ? "" : "s"} saved.` };
}, "Save supplier opening balances");

export const GET = withFinancePermission([["opening_balance", "view"]], handleGET);
export const POST = withFinancePermission([["opening_balance", "create"]], handlePOST);
