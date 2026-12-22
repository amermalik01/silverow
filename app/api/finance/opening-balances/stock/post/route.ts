// app/api/finance/opening-balances/stock/post/route.ts
// Role permissions: Setup › Roles › Finance › Opening Balances (see lib/services/finance/finance-access.ts).

import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { StockOpeningBalanceService } from "@/lib/services/finance/opening-balances/stock/stock-opening-balance.service";
import { currentUserId, jsonBody, obHandler, readIds } from "@/lib/services/finance/opening-balances/opening-balance-common";

/** POST { ids: [...] }: posts the lines together (all or nothing). */
const handlePOST = obHandler(async ({ req, companyId }) => {
  const ids = readIds(await jsonBody(req));
  const result = await StockOpeningBalanceService.post(companyId, ids, (await currentUserId()) ?? undefined);
  const posted = Number(result.postedLines);
  return { ...result, posted, message: `${posted} stock opening balance line${posted === 1 ? "" : "s"} posted.` };
}, "Post stock opening balances");

export const POST = withFinancePermission([["opening_balance", "post"]], handlePOST);
