// app/api/finance/bank-feed/reconciliations/start/route.ts — GET ?account_id: what a new reconciliation starts from.

import { BankFeedError } from "@/lib/services/finance/bank-feed/bank-feed-common";
import { BankFeedReconciliationService } from "@/lib/services/finance/bank-feed/reconciliation.service";

import { ok, queryParams, withBankFeed } from "../../_shared";

export const GET = withBankFeed("view", "Could not load the account", async (req, _c: unknown, access) => {
  const accountId = queryParams(req).account_id ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) throw new BankFeedError("Choose the account.");
  return ok(await BankFeedReconciliationService.startInfo(access, accountId));
});
