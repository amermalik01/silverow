// app/api/finance/bank-feed/lines/[id]/match/route.ts — POST: match the line to G/L entries; DELETE: take the match off.

import { BankFeedLineService } from "@/lib/services/finance/bank-feed/line.service";
import { matchSchema } from "@/lib/validations/finance/bank-feed.schema";

import { type IdContext, idOf, ok, withBankFeed } from "../../../_shared";

export const POST = withBankFeed("edit", "Could not match the line", async (req, c: IdContext, access) => {
  const id = await idOf(c);
  await BankFeedLineService.match(access, id, matchSchema.parse(await req.json()).gl_entry_ids);
  return ok({ matched: true });
});

export const DELETE = withBankFeed("edit", "Could not unmatch the line", async (_req, c: IdContext, access) => {
  await BankFeedLineService.unmatch(access, await idOf(c));
  return ok({ unmatched: true });
});
