// app/api/finance/bank-feed/reconciliations/route.ts — GET: reconciliations table; POST: start one.

import { NextResponse } from "next/server";

import { BankFeedReconciliationService, RECONCILIATION_COLUMNS } from "@/lib/services/finance/bank-feed/reconciliation.service";
import { reconciliationCreateSchema, tableQuerySchema, type TableQueryInput } from "@/lib/validations/finance/bank-feed.schema";

import { ok, queryParams, withBankFeed } from "../_shared";

const querySchema = tableQuerySchema(RECONCILIATION_COLUMNS, "statement_date");

export const GET = withBankFeed("view", "Could not load the reconciliations", async (req, _c: unknown, access) => {
  const parsed = querySchema.safeParse(queryParams(req));
  if (!parsed.success) return NextResponse.json({ error: "Those filters aren't valid" }, { status: 400 });
  return ok(await BankFeedReconciliationService.list(access, parsed.data as TableQueryInput));
});

export const POST = withBankFeed("create", "Could not start the reconciliation", async (req, _c: unknown, access) => {
  const id = await BankFeedReconciliationService.create(access, reconciliationCreateSchema.parse(await req.json()));
  return ok(await BankFeedReconciliationService.get(access, id), 201);
});
