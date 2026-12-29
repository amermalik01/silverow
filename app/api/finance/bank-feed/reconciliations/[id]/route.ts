// app/api/finance/bank-feed/reconciliations/[id]/route.ts — GET / PUT (ticks, date, balance) / DELETE (draft) one reconciliation.

import { BankFeedReconciliationService } from "@/lib/services/finance/bank-feed/reconciliation.service";
import { reconciliationUpdateSchema } from "@/lib/validations/finance/bank-feed.schema";

import { type IdContext, idOf, ok, withBankFeed } from "../../_shared";

export const GET = withBankFeed("view", "Could not load the reconciliation", async (_req, c: IdContext, access) =>
  ok(await BankFeedReconciliationService.get(access, await idOf(c))),
);

export const PUT = withBankFeed("edit", "Could not save the reconciliation", async (req, c: IdContext, access) => {
  const id = await idOf(c);
  await BankFeedReconciliationService.update(access, id, reconciliationUpdateSchema.parse(await req.json()));
  return ok(await BankFeedReconciliationService.get(access, id));
});

export const DELETE = withBankFeed("delete", "Could not delete the reconciliation", async (_req, c: IdContext, access) => {
  await BankFeedReconciliationService.remove(access, await idOf(c));
  return ok({ deleted: true });
});
