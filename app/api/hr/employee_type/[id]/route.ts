// app/api/hr/employee_type/[id]/route.ts

import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/auth/authorize";
import { getCompanyId } from "@/lib/auth/getCompanyId";
import { EmployeeTypeService } from "@/lib/services/hr/employee_type.service";

export async function PUT(
  req: NextRequest,
  {
    params,
  }: {
    params: Promise<{ id: string }>;
  },
) {
  // Role-permission check (company super admins always pass).
  const denied = await guard("employees.edit");
  if (denied) return denied;

  try {
    const companyId = await getCompanyId();

    const body = await req.json();

    const { id } = await params;

    await EmployeeTypeService.update(companyId!, id, body);

    return NextResponse.json({
      success: true,
    });
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      { error: "Failed to update Employee Type" },
      { status: 500 },
    );
  }
}

export async function DELETE(
  req: NextRequest,
  {
    params,
  }: {
    params: Promise<{ id: string }>;
  },
) {
  // Role-permission check (company super admins always pass).
  const denied = await guard("employees.delete");
  if (denied) return denied;

  try {
    const companyId = await getCompanyId();

    const { id } = await params;

    await EmployeeTypeService.delete(companyId!, id);

    return NextResponse.json({
      success: true,
    });
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      { error: "Failed to delete Employee Type" },
      { status: 500 },
    );
  }
}
