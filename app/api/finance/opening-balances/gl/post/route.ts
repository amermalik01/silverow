// app/api/finance/opening-balances/gl/post/route.ts
// Role permissions: Setup › Roles › Finance › Opening Balances (see lib/services/finance/finance-access.ts).

import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { GLAccountOpeningBalanceService } from "@/lib/services/finance/opening-balances/gl/gl-account-opening-balance.service";
import { currentUserId, jsonBody, obHandler, readIds } from "@/lib/services/finance/opening-balances/opening-balance-common";

/** POST { ids: [...] }: posts the lines together (all or nothing). */
const handlePOST = obHandler(async ({ req, companyId }) => {
  const ids = readIds(await jsonBody(req));
  const result = await GLAccountOpeningBalanceService.post(companyId, ids, (await currentUserId()) ?? undefined);
  const posted = Number(result.posted);
  return { ...result, posted, message: `${posted} G/L account opening balance line${posted === 1 ? "" : "s"} posted.` };
}, "Post G/L account opening balances");

export const POST = withFinancePermission([["opening_balance", "post"]], handlePOST);
