// app/api/finance/bank-feed/imports/route.ts — GET: statement imports table; POST (multipart): import the file.

import { NextResponse } from "next/server";

import { BankFeedImportService, IMPORT_COLUMNS } from "@/lib/services/finance/bank-feed/import.service";
import { tableQuerySchema, type TableQueryInput } from "@/lib/validations/finance/bank-feed.schema";

import { ok, queryParams, withBankFeed } from "../_shared";
import { readUpload } from "./_upload";

const querySchema = tableQuerySchema(IMPORT_COLUMNS, "created_at");

export const GET = withBankFeed("view", "Could not load the statement imports", async (req, _c: unknown, access) => {
  const parsed = querySchema.safeParse(queryParams(req));
  if (!parsed.success) return NextResponse.json({ error: "Those filters aren't valid" }, { status: 400 });
  return ok(await BankFeedImportService.list(access, parsed.data as TableQueryInput));
});

export const POST = withBankFeed("create", "Could not import the statement", async (req, _c: unknown, access) => {
  const u = await readUpload(req);
  const id = await BankFeedImportService.commit(access, u.accountId, u.upload, u.template, { saveTemplate: u.saveTemplate, notes: u.notes });
  return ok(await BankFeedImportService.get(access, id), 201);
});
