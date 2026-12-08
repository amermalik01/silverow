// app/api/hr/designations/[id]/route.ts

import { NextRequest, NextResponse } from "next/server";

import { guard } from "@/lib/auth/authorize";
import { getCompanyId } from "@/lib/auth/getCompanyId";

import { DesignationService } from "@/lib/services/hr/designation.service";

export async function PUT(
  req: NextRequest,
  {
    params,
  }: {
    params: Promise<{ id: string }>;
  },
) {
  // Role-permission check (company super admins always pass).
  const denied = await guard("hr_designation.edit");
  if (denied) return denied;

  try {
    const companyId = await getCompanyId();

    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();

    const { id } = await params;

    await DesignationService.update(companyId, id, body);

    return NextResponse.json({
      success: true,
    });
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      {
        error: "Failed to update designation",
      },
      {
        status: 500,
      },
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
  const denied = await guard("hr_designation.delete");
  if (denied) return denied;

  try {
    const companyId = await getCompanyId();

    if (!companyId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    await DesignationService.delete(companyId, id);

    return NextResponse.json({
      success: true,
    });
  } catch (err) {
    console.error(err);

    return NextResponse.json(
      {
        error: "Failed to delete designation",
      },
      {
        status: 500,
      },
    );
  }
}
