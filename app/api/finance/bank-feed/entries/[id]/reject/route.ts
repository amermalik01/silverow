// app/api/finance/bank-feed/entries/[id]/reject/route.ts — POST: reject (approvers) or withdraw (the person who proposed it).

import { BankFeedEntryService } from "@/lib/services/finance/bank-feed/entry.service";
import { rejectSchema } from "@/lib/validations/finance/bank-feed.schema";

import { type IdContext, idOf, ok, withBankFeed } from "../../../_shared";

export const POST = withBankFeed(["post", "create"], "Could not reject the entry", async (req, c: IdContext, access) => {
  const id = await idOf(c);
  const body = rejectSchema.parse(await req.json().catch(() => ({})));
  await BankFeedEntryService.reject(access, id, body.reason, access.can("bank_feed", "post"));
  return ok(await BankFeedEntryService.get(access, id));
});
