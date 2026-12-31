// app/api/finance/vat/returns/[id]/route.ts — GET: the documents a return closed (view)

import { VatReturnService } from "@/lib/services/finance/vat/vat-return.service";

import { idOf, ok, withVat, type IdContext } from "../../_shared";

export const GET = withVat("vat_return.view", "Could not load the VAT return", async (_req, context: IdContext, auth) =>
  ok(await VatReturnService.documents(auth, await idOf(context))),
);
