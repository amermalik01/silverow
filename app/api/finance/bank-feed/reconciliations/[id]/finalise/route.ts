// app/api/finance/bank-feed/reconciliations/[id]/finalise/route.ts — POST: finalise (difference must be nil).

import { BankFeedReconciliationService } from "@/lib/services/finance/bank-feed/reconciliation.service";

import { type IdContext, idOf, ok, withBankFeed } from "../../../_shared";

export const POST = withBankFeed("post", "Could not finalise the reconciliation", async (_req, c: IdContext, access) => {
  const id = await idOf(c);
  await BankFeedReconciliationService.finalise(access, id);
  return ok(await BankFeedReconciliationService.get(access, id));
});
