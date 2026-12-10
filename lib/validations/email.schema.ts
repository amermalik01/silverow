// lib/validations/email.schema.ts

import { z } from "zod";

import { EMAIL_PURPOSES, EMAIL_SOURCES, EMAIL_TEMPLATE_KEYS } from "@/types/email";

const email = z.string().trim().toLowerCase().email("Enter a valid email address").max(254);

/** Comma/semicolon separated addresses, saved as "a@x.com, b@y.com". */
const emailList = z
  .string()
  .trim()
  .max(1000)
  .transform((value, ctx) => {
    const parts = value
      .split(/[,;\s]+/)
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean);
    for (const part of parts) {
      if (!z.string().email().safeParse(part).success) {
        ctx.addIssue({ code: "custom", message: `“${part}” isn't a valid email address` });
        return z.NEVER;
      }
    }
    return [...new Set(parts)].join(", ");
  });

export const templateKeySchema = z.enum(EMAIL_TEMPLATE_KEYS, "Choose a kind of email");

/** "prospect_offer" sends a prospect's price offer with the sales quote wording. */
export const emailSourceSchema = z.enum(EMAIL_SOURCES).optional().default("document");

const sourceMatchesTemplate = (v: { template_key: string; source: string }) => v.source === "document" || v.template_key === "sales_quote";
const sourceMessage = { message: "A price offer is emailed as a sales quote", path: ["source"] };

export const emailSenderSchema = z.object({
  purpose: z.enum(EMAIL_PURPOSES, "Choose what the address is for"),
  from_name: z.string().trim().max(120, "Keep the name under 120 characters"),
  email: z.union([z.literal(""), email]),
  cc: emailList.optional().default(""),
  bcc: emailList.optional().default(""),
  signature: z.string().trim().max(1000, "Keep the signature under 1000 characters").optional().default(""),
});

export const emailSendersUpdateSchema = z.object({
  senders: z.array(emailSenderSchema).min(1).max(EMAIL_PURPOSES.length),
});

export const emailTemplateSchema = z.object({
  sender_purpose: z.enum(EMAIL_PURPOSES, "Choose who it comes from"),
  subject: z.string().trim().min(1, "Add a subject").max(250, "Keep the subject under 250 characters"),
  heading: z.string().trim().min(1, "Add a heading").max(200, "Keep the heading under 200 characters"),
  intro: z.string().trim().max(4000).optional().default(""),
  closing: z.string().trim().max(2000).optional().default(""),
});

const MB = 1024 * 1024;
/** Total of the files a sender adds (the email service allows 40 MB including the PDF). */
export const MAX_EXTRA_FILES = 5;
export const MAX_EXTRA_BYTES = 25 * MB;

/** Only files uploaded through this app's own file storage (UploadThing) can be attached. */
const UPLOADED_URL = /^https:\/\/([a-z0-9-]+\.ufs\.sh|utfs\.io)\/f\/[A-Za-z0-9._~%-]+$/;

const fileName = z.string().trim().min(1).max(200);
const fileSize = z.number().int().min(0).max(16 * MB, "Each file can be up to 16 MB");

export const emailExtraFileSchema = z.object({
  name: fileName,
  url: z.string().regex(UPLOADED_URL, "Attach files by uploading them here"),
  size: fileSize,
  type: z.string().trim().max(150).optional().default(""),
});

const filesTotal = <T extends { size: number }>(files: T[], ctx: z.RefinementCtx) => {
  if (files.reduce((s, f) => s + f.size, 0) > MAX_EXTRA_BYTES)
    ctx.addIssue({ code: "custom", message: "Attached files can be up to 25 MB together" });
};

export const emailPreviewSchema = z.object({
  template_key: templateKeySchema,
  source: emailSourceSchema,
  record_id: z.guid("Choose a document").nullable().optional(),
  /** Unsaved wording, so the preview follows the editor as you type. */
  draft: emailTemplateSchema.optional(),
  note: z.string().trim().max(2000).optional().default(""),
  /** Files the sender added, so the preview lists them. Only name and size are needed here. */
  files: z
    .array(z.object({ name: fileName, size: fileSize }))
    .max(MAX_EXTRA_FILES, `Up to ${MAX_EXTRA_FILES} files`)
    .optional()
    .default([])
    .superRefine(filesTotal),
}).refine(sourceMatchesTemplate, sourceMessage);

export const emailSendSchema = z.object({
  template_key: templateKeySchema,
  source: emailSourceSchema,
  record_id: z.guid("Choose a document"),
  to: z.array(email).min(1, "Add who it goes to").max(10, "Up to 10 people at once"),
  cc: z.array(email).max(10, "Up to 10 copies").optional().default([]),
  subject: z.string().trim().max(250).optional(),
  note: z.string().trim().max(2000).optional().default(""),
  files: z
    .array(emailExtraFileSchema)
    .max(MAX_EXTRA_FILES, `Up to ${MAX_EXTRA_FILES} files`)
    .optional()
    .default([])
    .superRefine(filesTotal),
}).refine(sourceMatchesTemplate, sourceMessage);

export const emailTestSchema = z.object({
  template_key: templateKeySchema,
  to: email,
  record_id: z.guid().nullable().optional(),
  draft: emailTemplateSchema.optional(),
});

export type EmailSenderInput = z.infer<typeof emailSenderSchema>;
export type EmailTemplateInput = z.infer<typeof emailTemplateSchema>;
export type EmailPreviewInput = z.infer<typeof emailPreviewSchema>;
export type EmailSendInput = z.infer<typeof emailSendSchema>;
export type EmailTestInput = z.infer<typeof emailTestSchema>;
