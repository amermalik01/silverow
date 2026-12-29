// app/api/finance/bank-feed/entries/route.ts — GET: proposed entries (?status=pending|approved|rejected|all).

import { BankFeedEntryService } from "@/lib/services/finance/bank-feed/entry.service";

import { ok, queryParams, withBankFeed } from "../_shared";

const STATUSES = ["pending", "approved", "rejected", "all"] as const;

export const GET = withBankFeed("view", "Could not load the proposed entries", async (req, _c: unknown, access) => {
  const q = queryParams(req);
  const status = STATUSES.find((s) => s === q.status) ?? "pending";
  const accountId = q.account_id && /^[0-9a-f-]{36}$/i.test(q.account_id) ? q.account_id : undefined;
  return ok({ rows: await BankFeedEntryService.list(access, status, accountId), can_post: access.can("bank_feed", "post"), user_id: access.userId, is_admin: access.isAdmin });
});
