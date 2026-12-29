// app/api/finance/bank-feed/lines/[id]/ignore/route.ts — POST: ignore the line (with a reason); DELETE: bring it back.

import { BankFeedLineService } from "@/lib/services/finance/bank-feed/line.service";
import { ignoreSchema } from "@/lib/validations/finance/bank-feed.schema";

import { type IdContext, idOf, ok, withBankFeed } from "../../../_shared";

export const POST = withBankFeed("edit", "Could not ignore the line", async (req, c: IdContext, access) => {
  await BankFeedLineService.ignore(access, await idOf(c), ignoreSchema.parse(await req.json()).reason);
  return ok({ ignored: true });
});

export const DELETE = withBankFeed("edit", "Could not restore the line", async (_req, c: IdContext, access) => {
  await BankFeedLineService.restore(access, await idOf(c));
  return ok({ restored: true });
});
