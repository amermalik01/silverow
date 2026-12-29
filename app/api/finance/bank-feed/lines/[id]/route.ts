// app/api/finance/bank-feed/lines/[id]/route.ts — GET: the line, its matches, suggestions (?search=) and proposed entries.

import { BankFeedLineService } from "@/lib/services/finance/bank-feed/line.service";

import { type IdContext, idOf, ok, queryParams, withBankFeed } from "../../_shared";

export const GET = withBankFeed("view", "Could not load the bank line", async (req, c: IdContext, access) => {
  const search = (queryParams(req).search ?? "").slice(0, 100);
  return ok(await BankFeedLineService.detail(access, await idOf(c), { search, canPost: access.can("bank_feed", "post") }));
});
