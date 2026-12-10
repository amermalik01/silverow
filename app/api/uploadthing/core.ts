// app/api/uploadthing/core.ts

import { createUploadthing, type FileRouter } from "uploadthing/next";
import { UploadThingError, UTApi } from "uploadthing/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { pool } from "@/lib/db";
import { authorize } from "@/lib/auth/authorize";
import { TEMPLATE_INFO } from "@/lib/email/defaults";
import { EMAIL_SOURCES, EMAIL_TEMPLATE_KEYS } from "@/types/email";
import { z } from "zod";

const f = createUploadthing();

/** UploadThing file key from a ufs.sh / utfs.io URL ("…/f/<key>"). */
export function uploadThingKeyFromUrl(url?: string | null): string | null {
  if (!url) return null;
  const match = /\/f\/([^/?#]+)/.exec(url);
  return match ? decodeURIComponent(match[1]) : null;
}

export const OurFileRouter = {
  attachmentUploader: f({
    pdf: { maxFileSize: "16MB", maxFileCount: 5 },
    image: { maxFileSize: "8MB", maxFileCount: 5 },
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
      maxFileSize: "16MB",
      maxFileCount: 5,
    },
    "application/vnd.ms-excel": { maxFileSize: "16MB", maxFileCount: 5 },
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
      maxFileSize: "16MB",
      maxFileCount: 5,
    },
    "application/msword": { maxFileSize: "16MB", maxFileCount: 5 },
    "text/plain": { maxFileSize: "2MB", maxFileCount: 5 },
  })
    .input(
      z.object({
        module: z.string().min(1).max(100),
        recordId: z.string().min(1).max(200),
        folder: z.string().max(100).optional().default("General"),
      }),
    )
    .middleware(async ({ input }) => {
      const session = await getServerSession(authOptions);
      if (!session?.user?.company_id) {
        throw new UploadThingError("Unauthorized access to company tenant");
      }

      return {
        companyId: session.user.company_id,
        userId: session.user.id,
        module: input.module,
        recordId: input.recordId,
        folder: input.folder,
      };
    })
    .onUploadComplete(async ({ metadata, file }) => {
      // Auto-insert record into PostgreSQL upon successful UploadThing upload
      const fileUrl = file.ufsUrl ?? file.url;

      try {
        const result = await pool.query(
          `INSERT INTO attachments (company_id, module, record_id, folder, file_name, file_key, file_path, file_size, mime_type, uploaded_by)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            RETURNING id, folder, file_name, file_key, file_path, file_size, mime_type, created_at`,
          [
            metadata.companyId,
            metadata.module,
            metadata.recordId,
            metadata.folder || "General",
            file.name,
            file.key,
            fileUrl,
            file.size,
            file.type,
            metadata.userId,
          ],
        );
        console.log("Attachment saved:", result.rows[0]);

        return {
          attachmentId: result.rows[0].id,
          fileKey: file.key,
          fileUrl,
        };
      } catch (error) {
        console.error("Failed to save attachment:", error);
        throw new UploadThingError(
          "File uploaded but attachment record could not be saved",
        );
      }
    }),

  /* Company logo (Setup › Company › General). Saved straight to companies.logo_url */
  companyLogoUploader: f({
    "image/png": { maxFileSize: "2MB", maxFileCount: 1 },
    "image/jpeg": { maxFileSize: "2MB", maxFileCount: 1 },
    "image/webp": { maxFileSize: "2MB", maxFileCount: 1 },
    "image/svg+xml": { maxFileSize: "2MB", maxFileCount: 1 },
  })
    .middleware(async () => {
      const session = await getServerSession(authOptions);
      if (!session?.user?.company_id) {
        throw new UploadThingError("Unauthorized access to company tenant");
      }
      return { companyId: session.user.company_id };
    })
    .onUploadComplete(async ({ metadata, file }) => {
      const fileUrl = file.ufsUrl ?? file.url;

      const previous = await pool.query<{ logo_url: string | null }>(
        `SELECT logo_url FROM companies WHERE id = $1`,
        [metadata.companyId],
      );

      await pool.query(
        `UPDATE companies SET logo_url = $1, updated_at = NOW() WHERE id = $2`,
        [fileUrl, metadata.companyId],
      );

      /* Remove the replaced logo from storage (best effort) */
      const oldKey = uploadThingKeyFromUrl(previous.rows[0]?.logo_url);
      if (oldKey && oldKey !== file.key) {
        try {
          await new UTApi().deleteFiles(oldKey);
        } catch (error) {
          console.error("Failed to delete previous company logo:", error);
        }
      }

      return { fileUrl, fileKey: file.key };
    }),
  /* Extra files added to a document email (price lists, terms, photos…).
     Not saved as record attachments: the email just links them in when it is sent.
     Needs the same permission as emailing that kind of document. */
  emailAttachment: f({
    pdf: { maxFileSize: "16MB", maxFileCount: 5 },
    image: { maxFileSize: "16MB", maxFileCount: 5 },
    text: { maxFileSize: "16MB", maxFileCount: 5 },
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { maxFileSize: "16MB", maxFileCount: 5 },
    "application/vnd.ms-excel": { maxFileSize: "16MB", maxFileCount: 5 },
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { maxFileSize: "16MB", maxFileCount: 5 },
    "application/msword": { maxFileSize: "16MB", maxFileCount: 5 },
  })
    .input(
      z.object({
        template_key: z.enum(EMAIL_TEMPLATE_KEYS),
        source: z.enum(EMAIL_SOURCES).optional().default("document"),
      }),
    )
    .middleware(async ({ input }) => {
      const access = await authorize(
        input.source === "prospect_offer" ? "prospect_offer.view" : TEMPLATE_INFO[input.template_key].permission,
      );
      if (!access.ok) {
        throw new UploadThingError("You do not have permission to email this kind of document");
      }
      return { companyId: access.ctx.companyId, userId: access.ctx.userId };
    })
    .onUploadComplete(async ({ file }) => {
      return {
        name: file.name,
        url: file.ufsUrl ?? file.url,
        size: file.size,
        type: file.type,
      };
    }),
} satisfies FileRouter;

export type OurFileRouter = typeof OurFileRouter;
