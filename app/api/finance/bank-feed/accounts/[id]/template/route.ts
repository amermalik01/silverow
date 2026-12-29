// app/api/finance/bank-feed/accounts/[id]/template/route.ts — PUT: the account's import template.

import { BankFeedAccountService } from "@/lib/services/finance/bank-feed/account.service";
import { importTemplateSchema } from "@/lib/validations/finance/bank-feed.schema";

import { type IdContext, idOf, ok, withBankFeed } from "../../../_shared";

export const PUT = withBankFeed("edit", "Could not save the import template", async (req, c: IdContext, access) => {
  const id = await idOf(c);
  await BankFeedAccountService.saveTemplate(access, id, importTemplateSchema.parse(await req.json()));
  return ok(await BankFeedAccountService.get(access, id));
});
