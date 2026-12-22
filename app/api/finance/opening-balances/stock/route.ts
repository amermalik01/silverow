// app/api/finance/opening-balances/stock/route.ts
// Role permissions: Setup › Roles › Finance › Opening Balances (see lib/services/finance/finance-access.ts).

import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { StockOpeningBalanceService } from "@/lib/services/finance/opening-balances/stock/stock-opening-balance.service";
import type { StockOpeningBalancePayload } from "@/lib/services/finance/opening-balances/stock/stock-opening-balance.service";
import { jsonBody, obHandler, readLines } from "@/lib/services/finance/opening-balances/opening-balance-common";

/** GET ?status=Open|Posted */
const handleGET = obHandler(async ({ req, companyId }) => {
  const status = new URL(req.url).searchParams.get("status");
  const data = await StockOpeningBalanceService.list(companyId, status === "Open" || status === "Posted" ? status : undefined);
  return { data };
}, "Stock opening balances");

/** POST { lines: [...] }: saves lines (a line with an id changes that Open line). */
const handlePOST = obHandler(async ({ req, companyId }) => {
  const data = await StockOpeningBalanceService.save(companyId, { lines: readLines(await jsonBody(req)) as unknown as StockOpeningBalancePayload["lines"] });
  return { status: 201, data, message: `${data.length} stock opening balance line${data.length === 1 ? "" : "s"} saved.` };
}, "Save stock opening balances");

/** Lines that change saved lines also need Edit. */
async function editRules(req: Request) {
  const body = (await req
    .clone()
    .json()
    .catch(() => null)) as { lines?: Array<{ id?: unknown }> } | null;
  return Array.isArray(body?.lines) && body.lines.some((l) => l && l.id) ? ([["opening_balance", "edit"]] as const) : null;
}

export const GET = withFinancePermission([["opening_balance", "view"]], handleGET);
export const POST = withFinancePermission([["opening_balance", "create"]], handlePOST, { resolve: editRules });
