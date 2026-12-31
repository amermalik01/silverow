// app/api/finance/vat/returns/preview/route.ts — POST { from, to, include_open_before } → boxes and settlement journal (view)

import { VatReturnService } from "@/lib/services/finance/vat/vat-return.service";

import { ok, readBody, withVat } from "../../_shared";

export const POST = withVat("vat_return.view", "Could not prepare the VAT return", async (req, _c: unknown, auth) =>
  ok(await VatReturnService.preview(auth, await readBody(req))),
);
