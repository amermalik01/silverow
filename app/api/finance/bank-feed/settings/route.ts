// app/api/finance/bank-feed/settings/route.ts — GET / PUT: Bank Feed settings of the company.

import { BankFeedSummaryService } from "@/lib/services/finance/bank-feed/summary.service";
import { settingsSchema } from "@/lib/validations/finance/bank-feed.schema";

import { ok, withBankFeed } from "../_shared";

export const GET = withBankFeed("view", "Could not load the settings", async (_req, _c: unknown, access) => ok(await BankFeedSummaryService.settings(access)));

export const PUT = withBankFeed("edit", "Could not save the settings", async (req, _c: unknown, access) => {
  await BankFeedSummaryService.saveSettings(access, settingsSchema.parse(await req.json()));
  return ok(await BankFeedSummaryService.settings(access));
});
