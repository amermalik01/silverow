// app/api/finance/vat/settings/route.ts — GET (view) · PUT { vrn, settlement_account_id } (post)

import { VatReturnService } from "@/lib/services/finance/vat/vat-return.service";

import { ok, readBody, withVat } from "../_shared";

export const GET = withVat("vat_return.view", "Could not load the VAT return settings", async (_req, _c: unknown, auth) => ok(await VatReturnService.settings(auth)));

export const PUT = withVat("vat_return.post", "Could not save the VAT return settings", async (req, _c: unknown, auth) =>
  ok(await VatReturnService.saveSettings(auth, await readBody(req))),
);
