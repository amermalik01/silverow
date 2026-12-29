// app/api/finance/bank-feed/entries/[id]/approve/route.ts — POST: approve — creates and posts the journal, then matches it.

import { BankFeedEntryService } from "@/lib/services/finance/bank-feed/entry.service";

import { type IdContext, idOf, ok, withBankFeed } from "../../../_shared";

export const POST = withBankFeed("post", "Could not approve the entry", async (_req, c: IdContext, access) => {
  const id = await idOf(c);
  await BankFeedEntryService.approve(access, id);
  return ok(await BankFeedEntryService.get(access, id));
});
