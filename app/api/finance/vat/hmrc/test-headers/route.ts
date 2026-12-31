// app/api/finance/vat/hmrc/test-headers/route.ts — POST { client }: HMRC sandbox check of the fraud prevention headers (post)

import { VatReturnService } from "@/lib/services/finance/vat/vat-return.service";

import { fraudContext, ok, readBody, withVat } from "../../_shared";

export const POST = withVat("vat_return.post", "Could not check the headers with HMRC", async (req, _c: unknown, auth) => {
  const body = await readBody(req);
  return ok(await VatReturnService.testHeaders(auth, await fraudContext(req, auth, body.client)));
});
