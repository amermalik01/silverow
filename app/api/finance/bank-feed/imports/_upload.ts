// app/api/finance/bank-feed/imports/_upload.ts — reads the multipart upload of the import wizard.

import { BankFeedError } from "@/lib/services/finance/bank-feed/bank-feed-common";
import { MAX_FILE_BYTES } from "@/lib/services/finance/bank-feed/import.service";
import { importTemplateSchema } from "@/lib/validations/finance/bank-feed.schema";
import type { ImportTemplate } from "@/types/finance/bank-feed";

export async function readUpload(req: Request) {
  const form = await req.formData().catch(() => null);
  if (!form) throw new BankFeedError("Send the statement file.");
  const file = form.get("file");
  if (!file || typeof file === "string") throw new BankFeedError("Choose the statement file (CSV or Excel).");
  if (file.size > MAX_FILE_BYTES) throw new BankFeedError("The file is larger than 10 MB.");
  const accountId = String(form.get("account_id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) throw new BankFeedError("Choose the account.");
  const rawTemplate = form.get("template");
  let template: ImportTemplate | null = null;
  if (typeof rawTemplate === "string" && rawTemplate.trim()) {
    let json: unknown;
    try {
      json = JSON.parse(rawTemplate);
    } catch {
      throw new BankFeedError("The import template is not valid.");
    }
    template = importTemplateSchema.parse(json) as ImportTemplate;
  }
  const notes = String(form.get("notes") ?? "").trim().slice(0, 1000) || null;
  return {
    accountId,
    template,
    notes,
    saveTemplate: form.get("save_template") === "1",
    upload: { buffer: Buffer.from(await file.arrayBuffer()), fileName: file.name || "statement.csv" },
  };
}
