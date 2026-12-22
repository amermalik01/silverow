// app/api/finance/opening-balances/bank/route.ts
// Role permissions: Setup › Roles › Finance › Opening Balances (see lib/services/finance/finance-access.ts).

import { withFinancePermission } from "@/lib/services/finance/finance-access";
import { BankOpeningBalanceService } from "@/lib/services/finance/opening-balances/bank/bank-opening-balance.service";
import { jsonBody, obHandler } from "@/lib/services/finance/opening-balances/opening-balance-common";

/** GET ?status=Open|Posted&bank_account_id=&party_id=&party_type= */
const handleGET = obHandler(async ({ req, companyId }) => {
  const sp = new URL(req.url).searchParams;
  const status = sp.get("status");
  const partyType = sp.get("party_type");
  const data = await BankOpeningBalanceService.list(companyId, {
    bankAccountId: sp.get("bank_account_id") || sp.get("bank_gl_account_id") || undefined,
    partyId: sp.get("party_id") || undefined,
    partyType: partyType === "customer" || partyType === "supplier" ? partyType : undefined,
    status: status === "Open" || status === "Posted" ? status : undefined,
  });
  return { data };
}, "Bank opening balances");

/** POST { lines: [...] }: saves new Open lines. */
const handlePOST = obHandler(async ({ req, companyId }) => {
  const data = await BankOpeningBalanceService.create(companyId, await jsonBody(req));
  return { status: 201, data, message: `${data.length} bank opening balance line${data.length === 1 ? "" : "s"} saved.` };
}, "Save bank opening balances");

export const GET = withFinancePermission([["opening_balance", "view"]], handleGET);
export const POST = withFinancePermission([["opening_balance", "create"]], handlePOST);
