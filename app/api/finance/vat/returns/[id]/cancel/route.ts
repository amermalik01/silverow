// app/api/finance/vat/returns/[id]/cancel/route.ts — POST: cancel a return submitted by other means (post)

import { VatReturnService } from "@/lib/services/finance/vat/vat-return.service";

import { idOf, ok, withVat, type IdContext } from "../../../_shared";

export const POST = withVat("vat_return.post", "Could not cancel the VAT return", async (_req, context: IdContext, auth) =>
  ok(await VatReturnService.cancel(auth, await idOf(context))),
);
