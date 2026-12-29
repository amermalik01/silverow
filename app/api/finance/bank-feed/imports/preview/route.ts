// app/api/finance/bank-feed/imports/preview/route.ts — POST (multipart): read the file and show what would be imported (nothing saved).

import { BankFeedImportService } from "@/lib/services/finance/bank-feed/import.service";

import { ok, withBankFeed } from "../../_shared";
import { readUpload } from "../_upload";

export const POST = withBankFeed("create", "Could not read the statement", async (req, _c: unknown, access) => {
  const u = await readUpload(req);
  return ok(await BankFeedImportService.preview(access, u.accountId, u.upload, u.template));
});
