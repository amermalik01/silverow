// app/api/finance/bank-feed/lines/[id]/entries/route.ts — POST: propose a receipt, payment or journal for the line (waits for approval).

import { BankFeedEntryService } from "@/lib/services/finance/bank-feed/entry.service";
import { entrySchema } from "@/lib/validations/finance/bank-feed.schema";

import { type IdContext, idOf, ok, withBankFeed } from "../../../_shared";

export const POST = withBankFeed("create", "Could not propose the entry", async (req, c: IdContext, access) => {
  const id = await BankFeedEntryService.propose(access, await idOf(c), entrySchema.parse(await req.json()));
  return ok(await BankFeedEntryService.get(access, id), 201);
});
