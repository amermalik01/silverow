// app/api/finance/bank-feed/accounts/[id]/route.ts — GET / PUT / DELETE one feed account.

import { BankFeedAccountService } from "@/lib/services/finance/bank-feed/account.service";
import { accountSchema } from "@/lib/validations/finance/bank-feed.schema";

import { type IdContext, idOf, ok, withBankFeed } from "../../_shared";

export const GET = withBankFeed("view", "Could not load the account", async (_req, c: IdContext, access) =>
  ok(await BankFeedAccountService.get(access, await idOf(c))),
);

export const PUT = withBankFeed("edit", "Could not save the account", async (req, c: IdContext, access) => {
  const id = await idOf(c);
  await BankFeedAccountService.update(access, id, accountSchema.parse(await req.json()));
  return ok(await BankFeedAccountService.get(access, id));
});

export const DELETE = withBankFeed("delete", "Could not delete the account", async (_req, c: IdContext, access) => {
  await BankFeedAccountService.remove(access, await idOf(c));
  return ok({ deleted: true });
});
