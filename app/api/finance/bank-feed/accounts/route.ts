// app/api/finance/bank-feed/accounts/route.ts — GET: feed accounts table (?all=1: every account, for pickers); POST: new account.

import { NextResponse } from "next/server";

import { ACCOUNT_COLUMNS, BankFeedAccountService } from "@/lib/services/finance/bank-feed/account.service";
import { accountSchema, tableQuerySchema, type TableQueryInput } from "@/lib/validations/finance/bank-feed.schema";

import { ok, queryParams, withBankFeed } from "../_shared";

const querySchema = tableQuerySchema(ACCOUNT_COLUMNS, "name");

export const GET = withBankFeed("view", "Could not load the bank feed accounts", async (req, _c: unknown, access) => {
  const params = queryParams(req);
  if (params.all === "1") return ok(await BankFeedAccountService.options(access));
  const parsed = querySchema.safeParse(params);
  if (!parsed.success) return NextResponse.json({ error: "Those filters aren't valid" }, { status: 400 });
  return ok(await BankFeedAccountService.list(access, parsed.data as TableQueryInput));
});

export const POST = withBankFeed("create", "Could not create the account", async (req, _c: unknown, access) => {
  const id = await BankFeedAccountService.create(access, accountSchema.parse(await req.json()));
  return ok(await BankFeedAccountService.get(access, id), 201);
});
