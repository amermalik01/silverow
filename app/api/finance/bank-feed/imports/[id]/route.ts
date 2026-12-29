// app/api/finance/bank-feed/imports/[id]/route.ts — GET / DELETE one statement import.

import { BankFeedImportService } from "@/lib/services/finance/bank-feed/import.service";

import { type IdContext, idOf, ok, withBankFeed } from "../../_shared";

export const GET = withBankFeed("view", "Could not load the import", async (_req, c: IdContext, access) =>
  ok(await BankFeedImportService.get(access, await idOf(c))),
);

export const DELETE = withBankFeed("delete", "Could not delete the import", async (_req, c: IdContext, access) => {
  await BankFeedImportService.remove(access, await idOf(c));
  return ok({ deleted: true });
});
