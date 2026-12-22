// app/api/finance/opening-balances/supplier/post/route.ts
// Role permissions: Setup › Roles › Finance › Opening Balances (see lib/services/finance/finance-access.ts).

import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { CustomerSupplierOpeningBalanceService } from "@/lib/services/finance/opening-balances/customer-supplier-opening-balance.service";
import { currentUserId, jsonBody, obHandler, readIds } from "@/lib/services/finance/opening-balances/opening-balance-common";

/** POST { ids: [...] }: posts Open lines to the ledgers (all or nothing). */
const handlePOST = obHandler(async ({ req, companyId }) => {
  const ids = readIds(await jsonBody(req));
  const result = await CustomerSupplierOpeningBalanceService.post(companyId, "supplier", ids, await currentUserId());
  return { ...result, message: `${result.posted} supplier opening balance line${result.posted === 1 ? "" : "s"} posted.` };
}, "Post supplier opening balances");

export const POST = withFinancePermission([["opening_balance", "post"]], handlePOST);
