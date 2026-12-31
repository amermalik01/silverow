// app/api/finance/vat/hmrc/disconnect/route.ts — POST: forget the company's HMRC sign-in (post)

import { VatReturnService } from "@/lib/services/finance/vat/vat-return.service";

import { ok, withVat } from "../../_shared";

export const POST = withVat("vat_return.post", "Could not disconnect from HMRC", async (_req, _c: unknown, auth) => ok(await VatReturnService.disconnect(auth)));
