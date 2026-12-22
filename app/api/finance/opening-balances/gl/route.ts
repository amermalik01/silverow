// app/api/finance/opening-balances/gl/route.ts
// Role permissions: Setup › Roles › Finance › Opening Balances (see lib/services/finance/finance-access.ts).

import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { GLAccountOpeningBalanceService } from "@/lib/services/finance/opening-balances/gl/gl-account-opening-balance.service";
import { jsonBody, obHandler, readLines } from "@/lib/services/finance/opening-balances/opening-balance-common";

/** GET ?status=Open|Posted */
const handleGET = obHandler(async ({ req, companyId }) => {
  const status = new URL(req.url).searchParams.get("status");
  const data = await GLAccountOpeningBalanceService.list(companyId, status === "Open" || status === "Posted" ? status : undefined);
  return { data };
}, "GL opening balances");

/** POST { lines: [...] }: saves lines (a line with an id changes that Open line). */
const handlePOST = obHandler(async ({ req, companyId }) => {
  const data = await GLAccountOpeningBalanceService.save(companyId, await jsonBody(req));
  return { status: 201, data, message: `${data.length} G/L account opening balance line${data.length === 1 ? "" : "s"} saved.` };
}, "Save G/L account opening balances");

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
