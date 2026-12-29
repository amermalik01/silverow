// app/api/finance/bank-feed/accounts/bank-accounts/route.ts — GET: company bank account records to link.

import { BankFeedAccountService } from "@/lib/services/finance/bank-feed/account.service";

import { ok, withBankFeed } from "../../_shared";

export const GET = withBankFeed("view", "Could not load the bank accounts", async (_req, _c: unknown, access) => ok(await BankFeedAccountService.bankAccounts(access)));
