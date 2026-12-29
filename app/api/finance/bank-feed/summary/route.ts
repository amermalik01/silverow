// app/api/finance/bank-feed/summary/route.ts — GET: dashboard figures (optionally for one account).

import { BankFeedSummaryService } from "@/lib/services/finance/bank-feed/summary.service";

import { ok, queryParams, withBankFeed } from "../_shared";

export const GET = withBankFeed("view", "Could not load the bank feed dashboard", async (req, _c: unknown, access) => {
  const accountId = queryParams(req).account_id;
  return ok(await BankFeedSummaryService.summary(access, accountId && /^[0-9a-f-]{36}$/i.test(accountId) ? accountId : undefined));
});
