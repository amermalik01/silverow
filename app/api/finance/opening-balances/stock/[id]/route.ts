// app/api/finance/opening-balances/stock/[id]/route.ts
// Role permissions: Setup › Roles › Finance › Opening Balances (see lib/services/finance/finance-access.ts).

import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { StockOpeningBalanceService } from "@/lib/services/finance/opening-balances/stock/stock-opening-balance.service";
import type { StockOpeningBalancePayload } from "@/lib/services/finance/opening-balances/stock/stock-opening-balance.service";
import { fail, jsonBody, obHandler } from "@/lib/services/finance/opening-balances/opening-balance-common";

/** PUT { ...line }: changes an Open line. */
const handlePUT = obHandler(async ({ req, companyId, params }) => {
  const body = await jsonBody(req);
  if (!body || typeof body !== "object" || Array.isArray(body)) fail("Invalid request body.");
  const line = body as Record<string, unknown>;
  const [data] = await StockOpeningBalanceService.save(companyId, { lines: [{ ...line, id: params.id } as unknown as StockOpeningBalancePayload["lines"][number]] });
  return { data, message: "Stock opening balance updated." };
}, "Update stock opening balance");

const handleDELETE = obHandler(async ({ companyId, params }) => {
  await StockOpeningBalanceService.delete(companyId, params.id);
  return { message: "Stock opening balance deleted." };
}, "Delete stock opening balance");

export const PUT = withFinancePermission([["opening_balance", "edit"]], handlePUT);
export const DELETE = withFinancePermission([["opening_balance", "delete"]], handleDELETE);
