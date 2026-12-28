// app/api/expense-receipts/[id]/route.ts
// GET: open a receipt (?download=1 to save it). PUT: take it off a claim, or put it back.
// The service checks access: my own claim, or the Expenses permissions.

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { storedFileResponse } from "@/lib/http/stored-file";
import { ExpenseReceiptService } from "@/lib/services/hr/expense-receipt.service";

import { expenseErrorResponse } from "../../hr/expenses/_shared";

type Context = { params: Promise<{ id: string }> };

const idSchema = z.guid("Unknown receipt");

export const GET = withPermission("signed-in", async (req, context: Context) => {
  try {
    const file = await ExpenseReceiptService.file(idSchema.parse((await context.params).id));

    return await storedFileResponse(file, new URL(req.url).searchParams.get("download") === "1");
  } catch (err) {
    return expenseErrorResponse(err, "Could not open the receipt");
  }
});

export const PUT = withPermission("signed-in", async (req, context: Context) => {
  try {
    const id = idSchema.parse((await context.params).id);
    const { removed } = z.object({ removed: z.boolean() }).parse(await req.json());

    await ExpenseReceiptService.setRemoved(id, removed);

    return NextResponse.json({ data: { id, removed } });
  } catch (err) {
    return expenseErrorResponse(err, "Could not update the receipt");
  }
});
