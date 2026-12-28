// lib/validations/hr/employee-document.schema.ts
// Employee documents: what the employee sends with an upload, and what HR can change on a file.

import { z } from "zod";

import { DOCUMENT_CATEGORIES } from "@/types/hr/employee-document";

const category = z.enum(DOCUMENT_CATEGORIES, "Choose a category");
const expiryDate = z.iso.date("Enter a valid expiry date").nullable();

export const myDocumentUploadSchema = z.object({
  category,
  expiry_date: expiryDate.default(null),
});

export const employeeDocumentUpdateSchema = z
  .object({
    category: category.optional(),
    expiry_date: expiryDate.optional(),
    visible_to_employee: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to change");
