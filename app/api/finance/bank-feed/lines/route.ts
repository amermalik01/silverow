// app/api/finance/bank-feed/lines/route.ts — GET: bank lines table (?status=open|unmatched|…, ?account_id, ?import_id).

import { NextResponse } from "next/server";

import { BankFeedLineService, LINE_COLUMNS } from "@/lib/services/finance/bank-feed/line.service";
import { tableQuerySchema, type TableQueryInput } from "@/lib/validations/finance/bank-feed.schema";

import { ok, queryParams, withBankFeed } from "../_shared";

const querySchema = tableQuerySchema(LINE_COLUMNS, "txn_date");

export const GET = withBankFeed("view", "Could not load the bank lines", async (req, _c: unknown, access) => {
  const parsed = querySchema.safeParse(queryParams(req));
  if (!parsed.success) return NextResponse.json({ error: "Those filters aren't valid" }, { status: 400 });
  return ok(await BankFeedLineService.list(access, parsed.data as TableQueryInput));
});
