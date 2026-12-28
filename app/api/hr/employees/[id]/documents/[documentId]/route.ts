// app/api/hr/employees/[id]/documents/[documentId]/route.ts
// PUT: HR sets a file's category and expiry date, and whether the employee sees it in My Documents.

import { NextResponse } from "next/server";
import { z } from "zod";

import { withPermission } from "@/lib/auth/authorize";
import { EmployeeDocumentService } from "@/lib/services/hr/employee-document.service";
import { employeeDocumentUpdateSchema } from "@/lib/validations/hr/employee-document.schema";

import { benefitErrorResponse, visibleEmployee } from "../../benefits/_shared";

type Context = { params: Promise<{ id: string; documentId: string }> };

const notFound = () => NextResponse.json({ error: "Document not found" }, { status: 404 });

export const PUT = withPermission("employees.edit", async (req, context: Context, auth) => {
  try {
    const employee = await visibleEmployee(context.params, auth);
    if ("response" in employee) return employee.response;

    const documentId = z.guid().safeParse((await context.params).documentId);
    if (!documentId.success) return notFound();

    const change = employeeDocumentUpdateSchema.parse(await req.json());
    const saved = await EmployeeDocumentService.update(auth.companyId, employee.id, documentId.data, change);

    return saved ? NextResponse.json({ data: { id: documentId.data } }) : notFound();
  } catch (err) {
    return benefitErrorResponse(err, "Could not save the document");
  }
});
