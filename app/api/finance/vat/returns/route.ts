// app/api/finance/vat/returns/route.ts
// GET ?method=hmrc|other → submitted returns (view) · POST → submit a return (post)

import { VatReturnService } from "@/lib/services/finance/vat/vat-return.service";

import { fraudContext, ok, readBody, withVat } from "../_shared";

export const maxDuration = 60;

export const GET = withVat("vat_return.view", "Could not load the VAT returns", async (req, _c: unknown, auth) => {
  const m = req.nextUrl.searchParams.get("method");
  return ok(await VatReturnService.list(auth, m === "hmrc" || m === "other" ? m : null));
});

export const POST = withVat("vat_return.post", "Could not submit the VAT return", async (req, _c: unknown, auth) => {
  const body = await readBody(req);
  const fraud = body.method === "hmrc" ? await fraudContext(req, auth, body.client) : null;
  return ok(await VatReturnService.submit(auth, body, fraud), 201);
});
