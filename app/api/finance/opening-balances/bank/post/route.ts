// app/api/finance/opening-balances/bank/post/route.ts
// Role permissions: Setup › Roles › Finance › Opening Balances (see lib/services/finance/finance-access.ts).

import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { BankOpeningBalanceService } from "@/lib/services/finance/opening-balances/bank/bank-opening-balance.service";
import { currentUserId, jsonBody, obHandler, readIds } from "@/lib/services/finance/opening-balances/opening-balance-common";

/** POST { ids: [...] }: posts Open lines to the general ledger (all or nothing). */
const handlePOST = obHandler(async ({ req, companyId }) => {
  const ids = readIds(await jsonBody(req));
  const result = await BankOpeningBalanceService.post(companyId, ids, await currentUserId());
  return { ...result, message: `${result.posted} bank opening balance line${result.posted === 1 ? "" : "s"} posted.` };
}, "Post bank opening balances");

export const POST = withFinancePermission([["opening_balance", "post"]], handlePOST);
