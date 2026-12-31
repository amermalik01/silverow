// app/api/finance/vat/hmrc/obligations/route.ts — POST { client } → open VAT periods at HMRC (post)

import { VatReturnService } from "@/lib/services/finance/vat/vat-return.service";

import { fraudContext, ok, readBody, withVat } from "../../_shared";

export const POST = withVat("vat_return.post", "Could not load the VAT periods from HMRC", async (req, _c: unknown, auth) => {
  const body = await readBody(req);
  return ok(await VatReturnService.obligations(auth, await fraudContext(req, auth, body.client)));
});
