// app/api/finance/vat/hmrc/connect/route.ts — POST { return_to } → the HMRC sign-in address (post)

import { VatReturnService } from "@/lib/services/finance/vat/vat-return.service";

import { ok, readBody, withVat } from "../../_shared";

export const POST = withVat("vat_return.post", "Could not start the HMRC sign-in", async (req, _c: unknown, auth) => {
  const body = await readBody(req);
  return ok(await VatReturnService.startConnect(auth, String(body.return_to ?? "/")));
});
