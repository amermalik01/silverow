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
import { authorizeSelf } from "@/lib/auth/self";
import { EmployeeDocumentService, type UploadedFile } from "@/lib/services/hr/employee-document.service";
import { ExpenseReceiptService } from "@/lib/services/hr/expense-receipt.service";
import { myDocumentUploadSchema } from "@/lib/validations/hr/employee-document.schema";

const f = createUploadthing();

/** UploadThing file key from a ufs.sh / utfs.io URL ("…/f/<key>"). */
export function uploadThingKeyFromUrl(url?: string | null): string | null {
  if (!url) return null;
  const match = /\/f\/([^/?#]+)/.exec(url);
  return match ? decodeURIComponent(match[1]) : null;
}

/** The stored file as the HR services take it. */
const uploaded = (file: { name: string; key: string; url: string; ufsUrl?: string; size: number; type: string }): UploadedFile => ({
  name: file.name,
  key: file.key,
  url: file.ufsUrl ?? file.url,
  size: file.size,
  type: file.type,
});

/** Sets an employee's photo and removes the one it replaces from storage (best effort). */
async function saveEmployeePhoto(companyId: string, employeeId: string, file: UploadedFile): Promise<string> {
  const previous = await pool.query<{ photo_url: string | null }>(
    `UPDATE employees e SET photo_url = $3
       FROM (SELECT photo_url FROM employees WHERE id = $1 AND company_id = $2 FOR UPDATE) old
      WHERE e.id = $1 AND e.company_id = $2
      RETURNING old.photo_url`,
    [employeeId, companyId, file.url],
  );
  if (!previous.rows.length) throw new UploadThingError("The employee was not found");

  const oldKey = uploadThingKeyFromUrl(previous.rows[0].photo_url);
  if (oldKey && oldKey !== file.key) {
    try {
      await new UTApi().deleteFiles(oldKey);
    } catch (error) {
      console.error("Failed to delete the previous employee photo:", error);
    }
  }
  return file.url;
}

/** A refused HR step (no access, claim not editable…) as the message the form shows. */
const refused = (err: unknown, fallback: string): never => {
  if (err instanceof UploadThingError) throw err;
  throw new UploadThingError(err instanceof Error && err.message ? err.message : fallback);
};

const PHOTO_TYPES = {
  "image/jpeg": { maxFileSize: "2MB", maxFileCount: 1 },
  "image/png": { maxFileSize: "2MB", maxFileCount: 1 },
} as const;

const DOCUMENT_TYPES = {
  pdf: { maxFileSize: "16MB", maxFileCount: 5 },
  image: { maxFileSize: "8MB", maxFileCount: 5 },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { maxFileSize: "16MB", maxFileCount: 5 },
  "application/vnd.ms-excel": { maxFileSize: "16MB", maxFileCount: 5 },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { maxFileSize: "16MB", maxFileCount: 5 },
  "application/msword": { maxFileSize: "16MB", maxFileCount: 5 },
} as const;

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

  /* HR › Employees: the employee's photo (saved to employees.photo_url). */
  employeePhoto: f(PHOTO_TYPES)
    .input(z.object({ employeeId: z.string().uuid() }))
    .middleware(async ({ input }) => {
      // A new employee's photo goes up right after the record is created
      const edit = await authorize("employees.edit");
      const access = edit.ok ? edit : await authorize("employees.create");
      if (!access.ok) throw new UploadThingError("You do not have permission to change employee photos");

      const found = await pool.query(`SELECT 1 FROM employees WHERE id = $1 AND company_id = $2`, [
        input.employeeId,
        access.ctx.companyId,
      ]);
      if (!found.rows.length) throw new UploadThingError("The employee was not found");
      return { companyId: access.ctx.companyId, employeeId: input.employeeId };
    })
    .onUploadComplete(async ({ metadata, file }) => {
      const photoUrl = await saveEmployeePhoto(metadata.companyId, metadata.employeeId, uploaded(file));
      return { photoUrl };
    }),

  /* Employee Portal › My Profile: my own photo. */
  myPhoto: f(PHOTO_TYPES)
    .middleware(async () => {
      const self = await authorizeSelf();
      if (!self.ok) throw new UploadThingError("Sign in to change your photo");
      const employeeId = await EmployeeDocumentService.myEmployeeId(self.ctx);
      if (!employeeId) throw new UploadThingError("Your login is not linked to an employee record");
      return { companyId: self.ctx.companyId, employeeId };
    })
    .onUploadComplete(async ({ metadata, file }) => {
      const photoUrl = await saveEmployeePhoto(metadata.companyId, metadata.employeeId, uploaded(file));
      return { photoUrl };
    }),

  /* Employee Portal › My Documents: a file on my own employee record (HR sees it too). */
  myDocument: f(DOCUMENT_TYPES)
    .input(myDocumentUploadSchema)
    .middleware(async ({ input }) => {
      const self = await authorizeSelf();
      if (!self.ok) throw new UploadThingError("Sign in to add documents");
      const employeeId = await EmployeeDocumentService.myEmployeeId(self.ctx);
      if (!employeeId) throw new UploadThingError("Your login is not linked to an employee record");
      return {
        userId: self.ctx.userId,
        companyId: self.ctx.companyId,
        employeeId,
        category: input.category,
        expiry_date: input.expiry_date ?? null,
      };
    })
    .onUploadComplete(async ({ metadata, file }) => {
      await EmployeeDocumentService.addMine(
        { userId: metadata.userId, companyId: metadata.companyId, employeeId: metadata.employeeId },
        uploaded(file),
        { category: metadata.category, expiry_date: metadata.expiry_date },
      );
      return { fileName: file.name };
    }),

  /* Expenses: a receipt on one line of a claim (my own claim, or HR with Expenses access). */
  expenseReceipt: f({
    pdf: { maxFileSize: "8MB", maxFileCount: 10 },
    image: { maxFileSize: "8MB", maxFileCount: 10 },
  })
    .input(z.object({ claimId: z.string().uuid(), lineId: z.string().uuid() }))
    .middleware(async ({ input }) => {
      try {
        const owner = await ExpenseReceiptService.authorizeUpload(input.claimId, input.lineId);
        return { ...owner, claimId: input.claimId, lineId: input.lineId };
      } catch (err) {
        return refused(err, "The receipt can't be added to this claim");
      }
    })
    .onUploadComplete(async ({ metadata, file }) => {
      const receiptId = await ExpenseReceiptService.add(
        { userId: metadata.userId, companyId: metadata.companyId, claimId: metadata.claimId, lineId: metadata.lineId },
        uploaded(file),
      );
      return { receiptId };
    }),
} satisfies FileRouter;

export type OurFileRouter = typeof OurFileRouter;
